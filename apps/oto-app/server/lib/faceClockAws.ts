import { randomUUID } from 'node:crypto';
import { fromTokenFile } from '@aws-sdk/credential-provider-web-identity';
import { AssumeRoleCommand, STSClient } from '@aws-sdk/client-sts';
import {
  AssociateFacesCommand,
  CreateFaceLivenessSessionCommand,
  CreateUserCommand,
  DeleteFacesCommand,
  DeleteUserCommand,
  DescribeCollectionCommand,
  DetectFacesCommand,
  GetFaceLivenessSessionResultsCommand,
  IndexFacesCommand,
  RekognitionClient,
  SearchUsersByImageCommand,
} from '@aws-sdk/client-rekognition';

export const faceRegion = 'ap-southeast-7';
export const faceCollection = 'oto-face-clock-staging-park-pilot';
// Keep the existing R2 storage credentials out of the Rekognition credential chain.
function settings() {
  const roleArn = process.env.AWS_ROLE_ARN;
  const tokenFile = process.env.AWS_WEB_IDENTITY_TOKEN_FILE;
  if (!tokenFile || !/^arn:aws:iam::\d{12}:role\/oto-face-clock-staging-app$/.test(roleArn ?? '')) {
    throw new Error('Staging face clock credentials are unavailable');
  }
  return { roleArn: roleArn!, tokenFile };
}
function awsConfig() {
  const { roleArn, tokenFile } = settings();
  return {
    region: faceRegion,
    maxAttempts: 1,
    credentials: fromTokenFile({
      roleArn,
      webIdentityTokenFile: tokenFile,
      clientConfig: { region: faceRegion },
    }),
  };
}
function client() {
  return new RekognitionClient(awsConfig());
}

async function collectionSize() {
  const result = await client().send(
    new DescribeCollectionCommand({ CollectionId: faceCollection }),
  );
  if (result.UserCount === undefined || result.FaceCount === undefined)
    throw new Error('Collection size unavailable');
  return result.UserCount + result.FaceCount;
}

export async function startFaceCapture(attemptId: string) {
  const { roleArn } = settings();
  const camera = await new STSClient(awsConfig()).send(
    new AssumeRoleCommand({
      RoleArn: roleArn.replace(/-app$/, '-camera'),
      RoleSessionName: 'staging-face-camera',
      DurationSeconds: 900,
    }),
  );
  const credentials = camera.Credentials;
  if (!credentials?.AccessKeyId || !credentials.SecretAccessKey || !credentials.SessionToken)
    throw new Error('Camera unavailable');
  const result = await client().send(
    new CreateFaceLivenessSessionCommand({
      ClientRequestToken: attemptId,
      Settings: { AuditImagesLimit: 0 },
    }),
  );
  if (!result.SessionId) throw new Error('No camera session');
  return {
    sessionId: result.SessionId,
    region: faceRegion,
    credentials: {
      accessKeyId: credentials.AccessKeyId,
      secretAccessKey: credentials.SecretAccessKey,
      sessionToken: credentials.SessionToken,
    },
  };
}

export async function liveReference(sessionId: string) {
  const r = await client().send(new GetFaceLivenessSessionResultsCommand({ SessionId: sessionId }));
  if (r.Status !== 'SUCCEEDED' || (r.Confidence ?? 0) < 95 || !r.ReferenceImage?.Bytes) return null;
  return { image: r.ReferenceImage.Bytes, liveness: Math.round(r.Confidence!) };
}

export async function searchRoster(image: Uint8Array) {
  const result = await client().send(
    new SearchUsersByImageCommand({
      CollectionId: faceCollection,
      Image: { Bytes: image },
      MaxUsers: 2,
      UserMatchThreshold: 80,
    }),
  );
  const [first, second] = result.UserMatches ?? [];
  const score = first?.Similarity ?? 0;
  const singleFace = Boolean(result.SearchedFace) && !result.UnsearchedFaces?.length;
  return {
    singleFace,
    possibleDuplicate: Boolean(first),
    match:
      singleFace &&
      first?.User?.UserStatus === 'ACTIVE' &&
      first.User.UserId &&
      score >= 99 &&
      score - (second?.Similarity ?? 0) >= 3
        ? { userId: first.User.UserId, score: Math.round(score) }
        : null,
  };
}

export async function indexLiveFace(
  image: Uint8Array,
  identity: string,
  beforeIndex: () => Promise<void>,
) {
  const aws = client();
  const detected = await aws.send(
    new DetectFacesCommand({ Image: { Bytes: image }, Attributes: ['DEFAULT'] }),
  );
  if (detected.FaceDetails?.length !== 1) return null;
  const vectors = await collectionSize();
  // At USD 0.0000125 per face or user vector-month, 4,000 vectors cost USD 0.05.
  if (vectors + 2 > 4000) return null;
  if (vectors > 0) {
    const search = await searchRoster(image);
    if (!search.singleFace || search.possibleDuplicate) return null;
  }
  // Rekognition deduplicates the same input image and external ID on an indexing retry.
  await beforeIndex();
  const indexed = await aws.send(
    new IndexFacesCommand({
      CollectionId: faceCollection,
      Image: { Bytes: image },
      ExternalImageId: identity,
      QualityFilter: 'HIGH',
      MaxFaces: 1,
      DetectionAttributes: ['DEFAULT'],
    }),
  );
  return indexed.FaceRecords?.[0]?.Face?.FaceId ?? null;
}

export async function associateLiveFace(identity: string, faceId: string) {
  const aws = client();
  await aws.send(
    new CreateUserCommand({
      CollectionId: faceCollection,
      UserId: identity,
      ClientRequestToken: identity,
    }),
  );
  const r = await aws.send(
    new AssociateFacesCommand({
      CollectionId: faceCollection,
      UserId: identity,
      FaceIds: [faceId],
      ClientRequestToken: identity,
    }),
  );
  if (!r.AssociatedFaces?.some((f) => f.FaceId === faceId))
    throw new Error('Face association incomplete');
}

export async function removeLiveFace(identity: string, faceId: string | null) {
  const aws = client();
  try {
    await aws.send(
      new DeleteUserCommand({
        CollectionId: faceCollection,
        UserId: identity,
        ClientRequestToken: randomUUID(),
      }),
    );
  } catch (err) {
    if ((err as Error).name !== 'ResourceNotFoundException') throw err;
  }
  if (faceId) {
    const r = await aws.send(
      new DeleteFacesCommand({ CollectionId: faceCollection, FaceIds: [faceId] }),
    );
    const confirmed =
      r.DeletedFaces?.includes(faceId) ||
      r.UnsuccessfulFaceDeletions?.some(
        (f) => f.FaceId === faceId && f.Reasons?.length === 1 && f.Reasons[0] === 'FACE_NOT_FOUND',
      );
    if (!confirmed) throw new Error('Face deletion incomplete');
  }
}
