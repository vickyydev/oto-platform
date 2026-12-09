import { beoHostNames, type BeoSupportingHostNames } from "@shared/beoSupportingHosts";
import puppeteer from "puppeteer";
import path from "path";
import fs from "fs";
import DOMPurify from "isomorphic-dompurify";
import { Readable } from "stream";
import { getFileFromObjectStorage } from "./file-storage";
import { formatParkSignedDate, getLocalDateString } from "./timezone-utils";
import { EXPECTED_EXTRA_LABEL, SOCKS_PRINT_LABEL, expectedExtraWordsOf, socksWordsOf } from "@shared/beoGuestsSocks";
import { beoPackageIncludedOf } from "@shared/beoPackageLine";
import { guestOrdersPaidByLineOf } from "@shared/partyBookingLabel";
import type { BeoProgramme } from "@shared/beoProgramme";
import {
  NO_FOOD_FOR_PARTY,
  beoKitchenBlockOf,
  kitchenCakeWords,
  kitchenCountWords,
  kitchenNoteWords,
  kitchenTimeWords,
  type BeoKitchenBlock,
  type KitchenList,
  type KitchenMenu,
} from "./lib/beoKitchenLines";

// Resolve a stored branch logo before Chromium renders. Remote object storage
// is the normal deployment path; the local file is kept for older dev uploads.
async function getLogoAsDataUrl(logoUrl: string | undefined): Promise<string | undefined> {
  if (!logoUrl) return undefined;
  if (logoUrl.startsWith('data:')) return logoUrl;

  const match = /^\/(?:api\/files|uploads)\/branch-logos\/([^/?#]+)$/.exec(logoUrl);
  if (!match) return undefined;
  try {
    const filename = decodeURIComponent(match[1]);
    if (path.basename(filename) !== filename) return undefined;
    const stored = await getFileFromObjectStorage('branch-logos', filename);
    if (stored) {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stored.stream as Readable) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > 2 * 1024 * 1024) return undefined;
        chunks.push(bytes);
      }
      return `data:${stored.contentType};base64,${Buffer.concat(chunks).toString('base64')}`;
    }
    const filePath = path.join(process.cwd(), 'uploads', 'branch-logos', filename);
    if (!fs.existsSync(filePath)) return undefined;
    const buffer = fs.readFileSync(filePath);
    if (buffer.length > 2 * 1024 * 1024) return undefined;
    const base64 = buffer.toString('base64');
    const ext = path.extname(filePath).toLowerCase();
    let mimeType = 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') mimeType = 'image/jpeg';
    else if (ext === '.gif') mimeType = 'image/gif';
    else if (ext === '.svg') mimeType = 'image/svg+xml';
    else if (ext === '.webp') mimeType = 'image/webp';
    return `data:${mimeType};base64,${base64}`;
  } catch (error) {
    console.error('Failed to load branch logo for PDF', error);
    return undefined;
  }
}

function createBlankSignatureBlockHtml(): string {
  return `
    <div class="signatures-section" style="margin-top: 60px; page-break-inside: avoid;">
      <h2 style="color: #2d3748; margin-bottom: 30px;">Signatures</h2>
      <div style="display: flex; justify-content: space-between; gap: 40px;">
        <div class="employee-signature" style="flex: 1;">
          <div style="min-height: 80px; border-bottom: 2px solid #000; margin-bottom: 8px;"></div>
          <p style="margin: 4px 0; font-weight: bold;">Employee Signature</p>
          <p style="margin: 4px 0;">Name: ____________</p>
          <p style="margin: 4px 0;">Date: ____________</p>
        </div>
        <div class="employer-signature" style="flex: 1;">
          <div style="min-height: 80px; border-bottom: 2px solid #000; margin-bottom: 8px;"></div>
          <p style="margin: 4px 0; font-weight: bold;">Employer Signature</p>
          <p style="margin: 4px 0;">Name: ____________</p>
          <p style="margin: 4px 0;">Title: ____________</p>
          <p style="margin: 4px 0;">Date: ____________</p>
        </div>
      </div>
    </div>
  `;
}

export async function wrapContentInDocument(
  content: string, 
  branchHeader?: { name: string; address: string; logoUrl?: string },
  options?: { appendSignatureSection?: boolean }
): Promise<string> {
  if (content.trim().toLowerCase().startsWith('<!doctype')) {
    return DOMPurify.sanitize(content, { WHOLE_DOCUMENT: true });
  }
  
  const sanitizedContent = DOMPurify.sanitize(content);

  // Build header HTML based on what's available
  let headerHtml = '';
  if (branchHeader && (branchHeader.logoUrl || branchHeader.name || branchHeader.address)) {
    // Convert logo URL to data URL for PDF embedding
    const logoDataUrl = await getLogoAsDataUrl(branchHeader.logoUrl);
    const hasLogo = !!logoDataUrl;
    const hasInfo = !!(branchHeader.name || branchHeader.address);
    
    headerHtml = `<div class="branch-header" style="justify-content: ${hasLogo && hasInfo ? 'space-between' : hasLogo ? 'flex-start' : 'flex-end'};">`;
    
    if (hasLogo) {
      headerHtml += `
        <div class="branch-logo">
          <img src="${logoDataUrl}" alt="Company Logo" />
        </div>`;
    }
    
    if (hasInfo) {
      headerHtml += `
        <div class="branch-info">
          ${branchHeader.name ? `<div class="branch-name">${branchHeader.name}</div>` : ''}
          ${branchHeader.address ? `<div class="branch-address">${branchHeader.address}</div>` : ''}
        </div>`;
    }
    
    headerHtml += `</div>`;
  }

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    @page {
      size: A4;
      margin: 20mm;
    }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: #1a202c;
      max-width: 210mm;
      margin: 0 auto;
      padding: 0;
      background: white;
    }
    .branch-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: 30px;
      padding-bottom: 20px;
      border-bottom: 2px solid #1a365d;
    }
    .branch-logo {
      flex: 0 0 auto;
    }
    .branch-logo img {
      max-height: 60px;
      max-width: 150px;
    }
    .logo-placeholder {
      width: 80px;
      height: 60px;
      background: #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 4px;
      color: #64748b;
      font-size: 10px;
    }
    .branch-info {
      text-align: right;
      flex: 1;
      padding-left: 20px;
    }
    .branch-name {
      font-weight: 700;
      font-size: 16px;
      color: #1a365d;
    }
    .branch-address {
      font-size: 12px;
      color: #64748b;
      margin-top: 4px;
    }
    h1 {
      font-size: 24px;
      font-weight: 700;
      color: #1a365d;
      margin-bottom: 16px;
      margin-top: 24px;
      page-break-after: avoid;
    }
    h2 {
      font-size: 18px;
      font-weight: 600;
      color: #2d3748;
      margin-bottom: 12px;
      margin-top: 20px;
      page-break-after: avoid;
    }
    h3 {
      font-size: 16px;
      font-weight: 600;
      color: #4a5568;
      margin-bottom: 8px;
      margin-top: 16px;
      page-break-after: avoid;
    }
    p {
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    ul, ol {
      margin-left: 24px;
      margin-bottom: 12px;
    }
    li {
      margin-bottom: 6px;
    }
    strong {
      font-weight: 600;
    }
    a {
      color: #3182ce;
      text-decoration: underline;
    }
  </style>
</head>
<body>
  ${headerHtml}
  ${sanitizedContent}
  ${options?.appendSignatureSection ? createBlankSignatureBlockHtml() : ''}
</body>
</html>`;
}

export async function generatePdf(html: string, branchHeader?: { name: string; address: string; logoUrl?: string }): Promise<Buffer> {
  // Include blank signature section for unsigned contracts
  const wrappedHtml = await wrapContentInDocument(html, branchHeader, { appendSignatureSection: true });
  
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(wrappedHtml, { waitUntil: "networkidle0" });

    const pdfBytes = await page.pdf({
      format: "A4",
      margin: {
        top: "20mm",
        right: "20mm",
        bottom: "20mm",
        left: "20mm",
      },
      printBackground: true,
    });

    return Buffer.from(pdfBytes);
  } finally {
    await browser.close();
  }
}

interface SignatureData {
  employeeSignatureImage?: string;
  employeeSignedName?: string;
  employeeSignedDate?: string;
  employerSignatureImage?: string;
  employerSignedName?: string;
  employerSignedTitle?: string;
  employerSignedDate?: string;
}

export function createSignatureBlockHtml(signatureData: SignatureData): string {
  return `
    <div class="signatures-section" style="margin-top: 60px; page-break-inside: avoid;">
      <h2 style="color: #2d3748; margin-bottom: 30px;">Signatures</h2>
      <div style="display: flex; justify-content: space-between; gap: 40px;">
        <div class="employee-signature" style="flex: 1;">
          <div style="min-height: 80px; border-bottom: 2px solid #000; margin-bottom: 8px; display: flex; align-items: flex-end; padding-bottom: 5px;">
            ${signatureData.employeeSignatureImage 
              ? `<img src="${signatureData.employeeSignatureImage}" alt="Employee Signature" style="max-height: 70px; max-width: 200px;" />`
              : ''
            }
          </div>
          <p style="margin: 4px 0; font-weight: bold;">Employee Signature</p>
          ${signatureData.employeeSignedName 
            ? `<p style="margin: 4px 0;">Name: ${signatureData.employeeSignedName}</p>` 
            : '<p style="margin: 4px 0;">Name: ____________</p>'
          }
          ${signatureData.employeeSignedDate 
            ? `<p style="margin: 4px 0;">Date: ${signatureData.employeeSignedDate}</p>` 
            : '<p style="margin: 4px 0;">Date: ____________</p>'
          }
        </div>
        <div class="employer-signature" style="flex: 1;">
          <div style="min-height: 80px; border-bottom: 2px solid #000; margin-bottom: 8px; display: flex; align-items: flex-end; padding-bottom: 5px;">
            ${signatureData.employerSignatureImage 
              ? `<img src="${signatureData.employerSignatureImage}" alt="Employer Signature" style="max-height: 70px; max-width: 200px;" />`
              : ''
            }
          </div>
          <p style="margin: 4px 0; font-weight: bold;">Employer Signature</p>
          ${signatureData.employerSignedName 
            ? `<p style="margin: 4px 0;">Name: ${signatureData.employerSignedName}</p>` 
            : '<p style="margin: 4px 0;">Name: ____________</p>'
          }
          ${signatureData.employerSignedTitle 
            ? `<p style="margin: 4px 0;">Title: ${signatureData.employerSignedTitle}</p>` 
            : ''
          }
          ${signatureData.employerSignedDate 
            ? `<p style="margin: 4px 0;">Date: ${signatureData.employerSignedDate}</p>` 
            : '<p style="margin: 4px 0;">Date: ____________</p>'
          }
        </div>
      </div>
    </div>
  `;
}

function removeExistingSignatureSection(html: string): string {
  // Remove old-style signature sections from template
  let result = html;
  
  // Remove signature section with class="section" containing Signatures heading (any nesting level)
  result = result.replace(/<div class="section">\s*<h2>\s*Signatures?\s*<\/h2>[\s\S]*?(?:<\/div>\s*){2,3}/gi, '');
  
  // Remove section.signature-block
  result = result.replace(/<section[^>]*class="[^"]*signature-block[^"]*"[^>]*>[\s\S]*?<\/section>/gi, '');
  
  // Remove any div with signature-section class
  result = result.replace(/<div[^>]*class="[^"]*signature-section[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
  
  // Remove standalone signature-line divs
  result = result.replace(/<div class="signature-line"[^>]*>[\s\S]*?<\/div>/gi, '');
  
  // Remove the Digital Signature box pattern from old PDFs
  result = result.replace(/<div[^>]*style="[^"]*margin-top:\s*40px[^"]*padding:\s*20px[^"]*border:\s*2px solid[^"]*"[^>]*>[\s\S]*?<h3[^>]*>Digital Signature<\/h3>[\s\S]*?<\/div>/gi, '');
  
  // Remove old signatures section heading without content
  result = result.replace(/<h2>\s*Signatures?\s*<\/h2>\s*/gi, '');
  
  return result;
}

/**
 * SCRUM-1090 / SCRUM-1057: a signed contract or letter rebuilt from its
 * signing record carries one quiet line at the foot of every page
 * ("Rebuilt from the signing record on DD/MM/YYYY"). It is printed in the
 * existing bottom margin, so the margins, the page area and the page breaks
 * are those of every signed document; without it the PDF is made as before.
 */
export interface SignedPdfOptions {
  footerLine?: string;
}

function signedPdfFooterOptions(options?: SignedPdfOptions) {
  if (!options?.footerLine) return {};
  return {
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="width: 100%; padding: 0 20mm; font-size: 8px; color: #718096; font-family: 'Segoe UI', Arial, sans-serif; text-align: center;">${escapeText(options.footerLine)}</div>`,
  };
}

export async function generateSignedPdf(
  html: string,
  contractId: string,
  signatureName: string,
  signedAt: Date,
  branchHeader?: { name: string; address: string; logoUrl?: string },
  signatureImage?: string,
  employerSignatureData?: { name: string; title: string; image: string; date: string },
  options?: SignedPdfOptions
): Promise<Buffer> {
  const signedDateStr = formatParkSignedDate(signedAt);
  
  // Build signature data
  const signatureData: SignatureData = {
    employeeSignatureImage: signatureImage,
    employeeSignedName: signatureName,
    employeeSignedDate: signedDateStr,
    employerSignatureImage: employerSignatureData?.image,
    employerSignedName: employerSignatureData?.name,
    employerSignedTitle: employerSignatureData?.title,
    employerSignedDate: employerSignatureData?.date || signedDateStr,
  };
  
  // Remove existing signature section from template
  const cleanHtml = removeExistingSignatureSection(html);
  
  // Create the signature block HTML
  const signatureBlockHtml = createSignatureBlockHtml(signatureData);
  
  // Insert signature block before </body> or at the end
  const contentWithSignature = cleanHtml.includes("</body>") 
    ? cleanHtml.replace("</body>", `${signatureBlockHtml}</body>`)
    : cleanHtml + signatureBlockHtml;

  // Don't append signature section - we already have a filled-in one
  const wrappedHtml = await wrapContentInDocument(contentWithSignature, branchHeader, { appendSignatureSection: false });

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(wrappedHtml, { waitUntil: "networkidle0" });

    const pdfUint8Array = await page.pdf({
      format: "A4",
      margin: {
        top: "20mm",
        right: "20mm",
        bottom: "20mm",
        left: "20mm",
      },
      printBackground: true,
      ...signedPdfFooterOptions(options),
    });

    return Buffer.from(pdfUint8Array);
  } finally {
    await browser.close();
  }
}

// Generate signed letter PDF (resignation, termination, warning letters)
export async function generateSignedLetterPdf(
  html: string,
  letterId: string,
  letterType: string,
  signatureName: string,
  signedAt: Date,
  signatureImage: string,
  branchHeader?: { name: string; address: string; logoUrl?: string },
  options?: SignedPdfOptions
): Promise<Buffer> {
  const signedDateStr = formatParkSignedDate(signedAt);
  
  // Create employee-only signature block (letters typically only need employee signature)
  const signatureBlockHtml = `
    <div class="signatures-section" style="margin-top: 60px; page-break-inside: avoid;">
      <h2 style="color: #2d3748; margin-bottom: 30px;">Acknowledgment</h2>
      <div style="max-width: 400px;">
        <div class="employee-signature">
          ${signatureImage ? `<img src="${signatureImage}" alt="Signature" style="max-height: 80px; max-width: 200px; margin-bottom: 8px;" />` : ''}
          <div style="border-bottom: 2px solid #000; margin-bottom: 8px;"></div>
          <p style="margin: 4px 0; font-weight: bold;">Employee Signature</p>
          <p style="margin: 4px 0;">Name: ${signatureName}</p>
          <p style="margin: 4px 0;">Date: ${signedDateStr}</p>
        </div>
      </div>
    </div>
  `;
  
  // Remove any existing signature placeholders
  const cleanHtml = removeExistingSignatureSection(html);
  
  // Insert signature block
  const contentWithSignature = cleanHtml.includes("</body>") 
    ? cleanHtml.replace("</body>", `${signatureBlockHtml}</body>`)
    : cleanHtml + signatureBlockHtml;

  const wrappedHtml = await wrapContentInDocument(contentWithSignature, branchHeader, { appendSignatureSection: false });

  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(wrappedHtml, { waitUntil: "networkidle0" });

    const pdfUint8Array = await page.pdf({
      format: "A4",
      margin: {
        top: "20mm",
        right: "20mm",
        bottom: "20mm",
        left: "20mm",
      },
      printBackground: true,
      ...signedPdfFooterOptions(options),
    });

    return Buffer.from(pdfUint8Array);
  } finally {
    await browser.close();
  }
}

export interface BeoPdfData {
  eventType?: string;
  eventTitle: string;
  eventDate: string;
  startTime: string;
  endTime?: string;
  status: string;
  childName?: string;
  parentName?: string;
  bookingName?: string;
  /** SCRUM-1200: a party booked at a till: its booking number and the host's answer to who pays for what guests order during the party. */
  bookingNumber?: string | null;
  guestOrdersPaidBy?: string | null;
  whatsappPhone?: string;
  kidTurningAge?: number;
  numChildren?: number;
  numAdults?: number;
  /** SCRUM-1031: the guests the family expects beyond the planned counts, as the party stores them. */
  expectedExtraKids?: number | null;
  expectedExtraAdults?: number | null;
  /** SCRUM-1031: how the socks are paid for (shared/beoGuestsSocks.ts), and the note of "Other / Custom". */
  socksArrangement?: string | null;
  socksNote?: string | null;
  programName?: string;
  programDetails?: string;
  activities?: string;
  decoration?: string;
  location?: string;
  locationText?: string;
  allergiesNotes?: string;
  cakeNotes?: string;
  specialRequests?: string;
  internalStaffNotes?: string;
  partyHost?: {
    assignedName?: string;
    backupName?: string;
    supportingHostNames?: BeoSupportingHostNames;
    roleName?: string;
    responsibilities?: string[];
    notes?: string;
  };
  setupPlan?: {
    readyBy?: string;
    responsible?: string;
    tasks?: { itemLabel: string; notes?: string }[];
    notes?: string;
  };
  kitchenPlan?: {
    required?: boolean;
    menus?: {
      // SCRUM-1033: a dish's own serving time and its group, when it stores them (shared/beoServingTimes.ts).
      // A line's price is stored with it; the papers never print it (SCRUM-1098, D16).
      kids?: { quantity: number; itemName: string; notes?: string; price?: number; included?: boolean; source?: string; productCode?: string; serviceTime?: string; serviceGroup?: string }[];
      adults?: { quantity: number; itemName: string; notes?: string; price?: number; included?: boolean; source?: string; productCode?: string; serviceTime?: string; serviceGroup?: string }[];
      /** SCRUM-829: "Different for adults"; absent on a BEO saved before the switch (shared/kitchenAdults.ts). */
      adultsDiffer?: boolean;
      kidsFoodTime?: string;
      adultsFoodTime?: string;
    };
    simplifiedMenus?: {
      kids?: { itemName: string; notes?: string; price?: number; included?: boolean; source?: string }[];
      adults?: { itemName: string; notes?: string; price?: number; included?: boolean; source?: string }[];
    };
    setMenuEnabled?: boolean;
    setMenuTemplateName?: string;
    setMenuSelectionStatus?: { isSubmitted: boolean; submittedAt: string | null } | null;
    cakeMode?: string;
    cakeQuantity?: number;
    cakeTime?: string;
    cakeNotes?: string;
    notes?: string;
    /** SCRUM-1098: the Day-of view's "Dietary Notes", one of the places the one allergy is read from (D8). */
    dietaryNotes?: string;
  };
  /**
   * SCRUM-1098 (F1): the items of the party's set menu as Settings stores them, so the kitchen
   * lines take their group's label by group id, the kitchen's names and portions (D14 C). Absent:
   * the set menu prints as before, by the stored lines alone.
   */
  setMenuItems?: readonly unknown[] | null;
  /**
   * SCRUM-1098 (F1): the party's `beo_steps_done_at`, when the route knows it: a party made since
   * the release whose steps are not finished reads its adults' food "not chosen yet" (D6).
   */
  beoStepsDoneAt?: Date | string | null;
  barPlan?: {
    serviceTime?: string;
    items?: { quantity: number; itemName: string; notes?: string; source?: string; price?: number; productCode?: string; serviceTime?: string; serviceGroup?: string }[];
  };
  /** SCRUM-970: the park's time zone, for every date and time the papers print; the park group's default when absent. */
  parkTimeZone?: string;
  /** SCRUM-1167: false where the party's park types its deposits (not at the POS): the extras line leaves the POS out. */
  posTakesDeposits?: boolean;
  /**
   * The package's lines and notes as Party Details stores them (SCRUM-1098, D16: their names
   * only, never an amount; the money is the POS's and lives in the Money part and the Quote PDF).
   */
  partyExtras?: Array<{ label: string; qty: number }>;
  partyDetails?: {
    packageName?: string;
    items?: { id?: string; label: string; type: string; notes?: string }[];
    notes?: string;
  };
  /**
   * SCRUM-1098 (F2, D22): the party's programme, the one list (shared/beoProgramme.ts,
   * `readBeoProgramme`): its rows in time order with who runs each and a note, the rows hidden from
   * the timeline (an activity hidden there is still on the Entertainment list) and the rows with no
   * time. Absent: the paper prints no Programme.
   */
  programme?: Pick<BeoProgramme, "rows" | "hidden" | "untimed">;
  /**
   * SCRUM-1028: the package as the party's own snapshot stores it (beo_package_snapshots), for the
   * header: its name and what it includes. Absent: no package applied.
   */
  packageSnapshot?: {
    packageName?: string | null;
    kidsIncluded?: number | null;
    adultsIncluded?: number | null;
    includedSummary?: string | null;
  };
  /** When the paper was made (the park's clock prints it); now when absent. */
  printedAt?: Date | string;
  branchName?: string;
  branchAddress?: string;
  branchLogoUrl?: string;
}

/** SCRUM-970: the park's time zone when it names one the clock knows; else the park group's default (Bangkok). */
function parkZoneOf(timeZone: string | null | undefined): string {
  const zone = timeZone?.trim();
  if (!zone) return "Asia/Bangkok";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return zone;
  } catch {
    return "Asia/Bangkok";
  }
}

/** SCRUM-970: a moment's day and month on the park's clock ("13 Nov"); empty when it is no moment. */
export function parkDayMonthOf(at: string | Date, timeZone: string | null | undefined): string {
  const when = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(when.getTime())) return "";
  return when.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: parkZoneOf(timeZone) });
}

/** SCRUM-970: a moment's date on the park's clock, dd/mm/yyyy (`formatParkSignedDate`'s form, at the party's park). */
export function parkDateOf(at: Date, timeZone: string | null | undefined): string {
  const [year, month, day] = getLocalDateString(at, parkZoneOf(timeZone)).split("-");
  return `${day}/${month}/${year}`;
}

/**
 * SCRUM-1098 (the boards): when a paper was printed, on the park's clock: "12 Dec 2026, 09:00";
 * a moment that is none prints nothing.
 */
export function parkPrintedWordsOf(at: string | Date, timeZone: string | null | undefined): string {
  const when = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(when.getTime())) return "";
  const zone = parkZoneOf(timeZone);
  const day = when.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: zone });
  const time = when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zone });
  return `${day}, ${time}`;
}

/**
 * SCRUM-1098 (the boards): the party's day as both papers print it, "Sat 12 Dec 2026"; a date that is
 * no yyyy-mm-dd prints as stored. The stored date is the park's own day: read as such, never moved by
 * the server's clock.
 */
export function beoEventDayWords(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || "").trim());
  if (!m) return dateStr || "";
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(at.getTime()) || at.getUTCDate() !== Number(m[3])) return dateStr;
  return at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(/,/g, "");
}

/** The party's times as both papers print them: "14:00–17:00", or the start alone. */
function beoTimesWords(data: Pick<BeoPdfData, "startTime" | "endTime">): string {
  const start = (data.startTime || "").trim();
  const end = (data.endTime || "").trim();
  return start && end ? `${start}–${end}` : start || end;
}

/** Text for the page footer, which Chromium draws outside the page's own HTML: escaped here. */
const escapeText = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * The fonts every part of both papers prints in. Thai is named after the Latin faces so a Thai
 * name or note never falls to a box: the app's image installs fonts-thai-tlwg (Loma, Garuda) beside
 * fonts-liberation (Arial's metric twin); Leelawadee UI and Tahoma cover Thai on a Windows desk.
 */
const BEO_FONT_STACK = "'Helvetica Neue', Arial, 'Noto Sans Thai', Loma, Garuda, 'Leelawadee UI', Tahoma, sans-serif";

/**
 * SCRUM-1098 (F2, D21 B; Q1): THE PRINT'S BLOCK COLOURS, the one place they live. Both papers take
 * them from here. They are PLACEHOLDERS, the editor's four section colours, until the operations
 * lead's 12 November print reference arrives (Q1); matching them is story L2's change here and only
 * here. Every one is a light tint that prints as a light grey in black and white: each block also has
 * an ink border and an ink rule under its title, and the allergy a heavy black border and the word
 * "Allergy", so nothing depends on a colour.
 */
export const BEO_PRINT_TINTS = {
  party: "#FCEEF5",
  programme: "#F2EEFB",
  kitchen: "#EAF3FC",
  setup: "#EAF3FC",
  bar: "#EAF3FC",
  entertainment: "#F2EEFB",
  cake: "#EAF3FC",
  notes: "#FFF6D6",
  allergy: "#FFF1EF",
} as const;
/** The ink, the quiet text and the rules of both papers (the boards' tokens). */
const BEO_PRINT_INK = { ink: "#1D1D1B", muted: "#4A433D", rule: "#8C8279", hairline: "#E6E0D9" } as const;
/** What the footer says of the colours while they are placeholders (Q1). */
export const BEO_PRINT_TINTS_NOTE = "Block colours are placeholders until the 12 Nov reference";

/** The tokens of both papers as CSS custom properties. */
const beoPrintTokensCss = () =>
  `:root { ${Object.entries(BEO_PRINT_INK).map(([k, v]) => `--${k}: ${v};`).join(" ")} ${Object.entries(BEO_PRINT_TINTS).map(([k, v]) => `--tint-${k}: ${v};`).join(" ")} }`;

/** The octagon the boards draw beside the word "Allergy" (ink only, so it prints in black and white). */
const ALLERGY_ICON = '<svg class="allergy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"/></svg>';

/**
 * The party's one allergy as both papers print it (D8; `beoKitchenBlockOf`, which reads it only
 * through shared/beoAllergy.ts): its full text under a heavy black border, or "No allergy recorded.
 * Ask the family." in grey with a dashed border. Never "all clear".
 */
function allergyBandHtml(allergy: BeoKitchenBlock["allergy"], cls: string, s: (v: string) => string): string {
  const none = allergy.state !== "recorded";
  return `<div class="${cls}${none ? " none" : ""}" data-allergy="${none ? "none_recorded" : "recorded"}"><span class="allergy-label">${ALLERGY_ICON}Allergy</span><span class="allergy-text">${s(allergy.words)}</span></div>`;
}

/**
 * SCRUM-1028: the line Chromium prints at the foot of EVERY page of the Staff BEO: the party, its day
 * and time, and "Page n of m", so a loose second page says whose party it belongs to. SCRUM-1098
 * (F2, the board): the day as the header prints it, and while the block colours are placeholders, so
 * (Q1).
 */
export function beoPdfFooterTemplate(data: Pick<BeoPdfData, "eventTitle" | "eventDate" | "startTime" | "endTime">): string {
  const when = [beoEventDayWords(data.eventDate), beoTimesWords(data)].filter(Boolean).join(" · ");
  return `<div style="width: 100%; padding: 0 15mm; font-size: 8px; color: ${BEO_PRINT_INK.muted}; font-family: ${BEO_FONT_STACK}; display: flex; justify-content: space-between; gap: 12px;">
    <span>Staff BEO &middot; ${escapeText(data.eventTitle || "")}${when ? ` &middot; ${escapeText(when)}` : ""} &middot; ${escapeText(BEO_PRINT_TINTS_NOTE)}</span>
    <span style="white-space: nowrap;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;
}

/** The words a person or a place that is not set prints as (MINIMAL_BRIEF 4, point 6: one open, never a block). */
const NOT_SET = "Not set";

/** One row of the printed Programme: Time · Moment · Who · Note (the board's four columns). */
export interface BeoPdfProgrammeLine {
  time: string;
  moment: string;
  who: string;
  /** "Who" is a person not set yet ("Not set", in grey). */
  whoNotSet: boolean;
  note: string;
}

/**
 * SCRUM-1098 (F2, D22, D23, D26 B, D28): the Programme as the Staff BEO prints it, from the one list
 * (shared/beoProgramme.ts): one row per moment in time order, with who runs it (an activity's people,
 * "Outside company"; the party's host on "Guests arrive" and the setup's person on "Setup ready", else
 * "Not set") and its note (what the BEO says beside it, the words added to it, whether a show is on the
 * POS bill). Rows hidden from the timeline are not printed; a row with no time that no other block
 * shows is listed under it, never given a time.
 */
export function beoPdfProgrammeLinesOf(
  programme: Pick<BeoProgramme, "rows" | "untimed">,
  people: { host?: string | null; setup?: string | null } = {},
): { lines: BeoPdfProgrammeLine[]; untimed: string[] } {
  const lines = programme.rows.filter((row) => !!row.time).map((row): BeoPdfProgrammeLine => {
    let who = "";
    let whoNotSet = false;
    if (row.origin === "activity") {
      who = [row.outsideCompany ? "Outside company" : null, row.person].filter(Boolean).join(" · ");
    } else if (row.key === "setup_ready" || row.key === "guests_arrive") {
      const named = (row.key === "setup_ready" ? people.setup : people.host)?.trim() ?? "";
      who = named || NOT_SET;
      whoNotSet = !named;
    }
    const mark = row.billedShow
      ? row.billedShow.billable ? "On the POS bill" : null
      : row.outsideCompany ? "Not on the POS bill" : null;
    const note = [row.detail, row.words, mark].filter(Boolean).join(" · ");
    return { time: row.time ?? "", moment: row.label, who, whoNotSet, note };
  });
  const untimed = programme.untimed.filter((row) => row.home === "timeline").map((row) => [row.label, row.detail, row.words].filter(Boolean).join(" · "));
  return { lines, untimed };
}

/**
 * A kitchen list's rows as both papers print them (PART_ROUTES 14.3): each time of its own over its
 * dishes ("At 16:00 · Dessert"), each dish "name" and "× n" with its notes inside its own row (so a
 * page never parts a dish from its note), each choice not made, or the list's empty words.
 */
function kitchenRowsHtml(list: KitchenList, emptyWords: string | null, s: (v: string) => string): string {
  const rows: string[] = [];
  for (const group of list.times) {
    const at = kitchenTimeWords(group);
    if (at && group.lines.length) rows.push(`<tr data-kitchen-at><td colspan="2" class="at-time">${s(at)}</td></tr>`);
    for (const line of group.lines) {
      const notes = line.notes.map((note) => `<div class="dish-note" data-kitchen-note>${s(kitchenNoteWords(note))}</div>`).join('');
      rows.push(`<tr data-kitchen-line><td class="dish">${s(line.name)}${notes}</td><td class="count">${s(kitchenCountWords(line.count))}</td></tr>`);
    }
  }
  for (const open of list.openChoices) rows.push(`<tr data-open-choice><td colspan="2" class="open-choice">${s(open)}</td></tr>`);
  if (!rows.length && emptyWords) rows.push(`<tr data-kitchen-empty><td colspan="2" class="plain">${s(emptyWords)}</td></tr>`);
  return rows.join('');
}

/** One activity as the Entertainment block prints it: its time, its name and marks, its note, its people. */
interface BeoPdfAct {
  time: string | null;
  name: string;
  marks: string[];
  note: string | null;
  people: string;
}

/**
 * The Entertainment block's activities from the same list (D22): each activity once, an activity hidden
 * from the timeline included (it still happens), a show on the POS bill with no activity of its name
 * too; in time order, those with no time last ("No time set").
 */
function beoPdfActsOf(programme: Pick<BeoProgramme, "rows" | "hidden" | "untimed"> | undefined): BeoPdfAct[] {
  if (!programme) return [];
  const all = [...programme.rows, ...programme.hidden, ...programme.untimed].filter((row) => row.origin === "activity" || row.origin === "billed_show");
  const timed = all.filter((row) => row.minuteOfDay !== null).sort((a, b) => (a.minuteOfDay ?? 0) - (b.minuteOfDay ?? 0));
  const untimed = all.filter((row) => row.minuteOfDay === null);
  return [...timed, ...untimed].map((row) => ({
    time: row.time,
    name: row.label,
    marks: [row.outsideCompany ? "Outside company" : null, row.billedShow?.billable ? "On the POS bill" : null].filter((m): m is string => !!m),
    note: row.origin === "activity" ? row.words : null,
    people: row.person ?? "",
  }));
}

/** SCRUM-1138: the Notes block's label of the team's reminders, the Notes window's own words. */
export const BEO_REMINDERS_TITLE = "Reminders (not billed)";

/**
 * SCRUM-1138 (fault 3; PART_ROUTES 6, 15.6): the reminders (not billed) as the Staff BEO prints them:
 * every Party Details line but one kept as "included" (which the package's "Included" lists), read as
 * stored, each in the record's words ("Photo frame · bring tape", `reminderLineOf`). The Notes window
 * keeps a reminder as an old POS line item of kind "extra"; the POS never reads or charges those
 * lines (SCRUM-822), so none of them is an extra on the bill.
 */
export function beoPdfRemindersOf(items: readonly { label?: string; type?: string; notes?: string }[] | undefined): string[] {
  return (items ?? [])
    .filter((item) => item.type !== "included")
    .map((item) => [item.label?.trim(), item.notes?.trim()].filter(Boolean).join(" · "))
    .filter(Boolean);
}

/**
 * The Staff BEO as HTML, before Chromium prints it: what the page says, for a check to read.
 *
 * SCRUM-1098 (BEO redesign story F, F2; BUILD_PLAN.md 5.1; D13, D16 to D21; the approved look is
 * boards/Print-Staff.dc.html). In the order SCRUM-1028 set, each part a bordered block with a tinted
 * band (D21 B: the colours are placeholders, BEO_PRINT_TINTS):
 *   1. the header: the party's name, day, times and room; the park and when the paper was printed;
 *   2. PARTY: the child, the hosts, the planned guests, the booking name and the contact; the package
 *      and what it includes; what reception adds on arrival and the socks (SCRUM-1031); the extras on
 *      the POS bill by name; then the party's one allergy (D8) in a band that closes it;
 *   3. PROGRAMME: the one list (D22), Time · Moment · Who · Note, one row per moment;
 *   4. two columns: KITCHEN on the left, from the one kitchen builder the Kitchen sheet prints from
 *      (server/lib/beoKitchenLines.ts: "Margherita × 2", no slot labels once a set menu has its kitchen
 *      names, the allergy again at its top and at the top of every page it runs onto); SETUP, BAR,
 *      ENTERTAINMENT, CAKE and NOTES on the right (the whole width when there is no Kitchen to print).
 * NO MONEY anywhere (D16): no price, badge or mark beside a dish, a drink, the cake or a package line,
 * and no POS total, deposit or outstanding; the deposit and the bill are the POS's (the Money part and
 * the Quote PDF). The serving time stays in each menu's heading (D18, until Q10). Nothing is invented:
 * every name, count, time and person is the stored BEO's.
 * Long orders run onto the next page row by row: no block is held whole (in either column), a heading
 * never ends a page alone, a table's head (the Programme's, the Kitchen's allergy, each menu's heading)
 * opens every page it runs onto, and every page's foot names the party and its page
 * (beoPdfFooterTemplate).
 */
export async function beoPdfHtml(data: BeoPdfData): Promise<string> {
  const s = (str: string) => DOMPurify.sanitize(str);
  // SCRUM-970: every date and time the paper prints is the park's (the server's clock is UTC).
  const parkZone = parkZoneOf(data.parkTimeZone);
  const locationDisplay = data.locationText || data.location || '';
  const kitchen = beoKitchenBlockOf(data);

  /** One "Label: value" of a grid; nothing for a value that is not there. */
  const fact = (label: string, value: string | number | null | undefined, attrs = '') =>
    value === undefined || value === null || value === ''
      ? ''
      : `<div class="info-item"${attrs}><span class="info-label">${s(label)}:</span><span class="info-value">${typeof value === 'number' ? value : s(value)}</span></div>`;
  /** A fact across the grid's full width; nothing for a value that is not there. */
  const wideFact = (label: string, value: string | null | undefined, attrs = '') =>
    value ? `<div class="info-item wide"${attrs}><span class="info-label">${s(label)}:</span><span class="info-value">${s(value)}</span></div>` : '';
  /** A block: its tinted band with its title (and the band's few words on the right), then its body. */
  const band = (title: string, aside = '', badge = '') =>
    `<div class="band"><h2>${s(title)}${badge}</h2>${aside ? `<span class="band-aside">${s(aside)}</span>` : ''}</div>`;

  // ── 1. The header ───────────────────────────────────────────────────────────────────────────────
  const when = [beoEventDayWords(data.eventDate), beoTimesWords(data), locationDisplay].filter(Boolean).join(' · ');
  const printed = parkPrintedWordsOf(data.printedAt ?? new Date(), parkZone);

  // ── 2. Party ────────────────────────────────────────────────────────────────────────────────────
  // The party's facts in the board's two columns, read row by row: the child and the host, the planned
  // guests and the second host, the booking name and the contact. SCRUM-978: a host line only with a
  // name in it; a role prints only for a party with no named host.
  const host = data.partyHost;
  const childWords = [data.childName?.trim(), data.kidTurningAge ? `turns ${data.kidTurningAge}` : ''].filter(Boolean).join(', ');
  const guestsWords = [
    data.numChildren ? `${data.numChildren} ${data.numChildren === 1 ? 'kid' : 'kids'}` : '',
    data.numAdults ? `${data.numAdults} ${data.numAdults === 1 ? 'adult' : 'adults'}` : '',
  ].filter(Boolean).join(' · ');
  // The package: its name and what it includes in the words the BEO editor's Event Info shows from the
  // same snapshot (SCRUM-1029, shared/beoPackageLine.ts: "12 kids + 4 adults, play, programme, cake"),
  // then the lines Party Details includes, by name only.
  const pd = data.partyDetails;
  const pkg = data.packageSnapshot;
  const packageName = pd?.packageName || pkg?.packageName || '';
  const includedLines = (pd?.items ?? []).filter((i) => i.type === 'included').map((i) => [i.label, i.notes ? `(${i.notes})` : ''].filter(Boolean).join(' '));
  const included = [beoPackageIncludedOf(pkg), ...includedLines].filter(Boolean).join(', ');
  const packageWords = [packageName, included ? `Included: ${included}` : ''].filter(Boolean).join(' · ');
  // The extras the POS bills, by name only (D16): the shows on the POS bill. SCRUM-1138: Party Details'
  // lines are never billed by the POS (SCRUM-822); its extra lines are the team's reminders, printed
  // under their own label in Notes (`beoPdfRemindersOf`), never here (PART_ROUTES 15.6).
  const extraNames = [
    ...beoPdfActsOf(data.programme).filter((a) => a.marks.includes('On the POS bill')).map((a) => a.name),
  ].filter(Boolean);
  const extrasHtml = extraNames.length
    ? `<div class="info-item wide" data-fact="extras"><span class="info-label">Extras on the bill:</span><span class="info-value">${s(extraNames.join(' · '))}</span> <span class="quiet">· ${data.posTakesDeposits === false ? 'no money on this sheet' : 'deposit and bill on the POS, no money on this sheet'}</span></div>`
    : '';
  // SCRUM-1031: what reception adds on arrival and how the socks are paid, in the brief's words, one
  // line across the box. Information only: nothing is charged from either. Neither stored: nothing.
  const expectedExtraWords = expectedExtraWordsOf(data);
  const socksWords = socksWordsOf(data);
  const arrivalHtml = expectedExtraWords || socksWords
    ? `<div class="info-item wide arrival">${expectedExtraWords ? `<span data-fact="expected-extra"><span class="info-label">${s(EXPECTED_EXTRA_LABEL)}:</span><span class="info-value">${s(expectedExtraWords)}</span></span>` : ''}${expectedExtraWords && socksWords ? '<span class="sep"> · </span>' : ''}${socksWords ? `<span data-fact="socks"><span class="info-label">${s(SOCKS_PRINT_LABEL)}:</span><span class="info-value">${s(socksWords)}</span></span>` : ''}</div>`
    : '';
  const partyFacts = [
    fact('Birthday child', childWords),
    fact(data.eventType === "birthday" ? 'Birthday hosts' : 'Party host',
      beoHostNames(host?.assignedName, host?.supportingHostNames?.birthday)),
    host?.roleName && !host.assignedName ? fact('Host role', host.roleName) : '',
    fact('Guests planned', guestsWords),
    fact(data.eventType === "birthday" ? 'Program hosts' : 'Second host',
      beoHostNames(host?.backupName, host?.supportingHostNames?.program)),
    fact('Activity hosts', beoHostNames(undefined, host?.supportingHostNames?.activity)),
    fact('Booking name', data.bookingName),
    wideFact('Booked at the POS', [data.bookingNumber, guestOrdersPaidByLineOf(data.guestOrdersPaidBy)].filter(Boolean).join(' · '), ' data-fact="pos-booking"'),
    fact('Parent', data.parentName),
    fact('WhatsApp', data.whatsappPhone),
    wideFact('Package', packageWords, ' data-fact="package"'),
    arrivalHtml,
    extrasHtml,
    wideFact("Party extras", (data.partyExtras ?? []).map(x => x.qty > 1 ? `${x.label} × ${x.qty}` : x.label).join(" · ")),
  ].filter(Boolean);
  const hostNotesHtml = host?.notes ? `<p class="notes">${s(host.notes)}</p>` : '';
  // The party's one allergy closes the Party block, always: recorded in full, or "No allergy recorded.
  // Ask the family." (D8; BUILD_PLAN 5.1: "the band under the facts").
  const partyHtml = `
    <section class="block part" data-part="party" style="--tint: var(--tint-party);">
      ${band('Party')}
      <div class="block-body">
        ${partyFacts.length ? `<div class="info-grid">${partyFacts.join('')}</div>` : ''}
        ${hostNotesHtml}
        ${allergyBandHtml(kitchen.allergy, 'allergy-band', s)}
      </div>
    </section>`;

  // ── 3. Programme ────────────────────────────────────────────────────────────────────────────────
  // SCRUM-1098 (F2, D22): the one list, printed once, each row with who runs it and its note. Its band
  // and its columns' heads are the table's head, so they open every page the Programme runs onto.
  const programmeLines = data.programme
    ? beoPdfProgrammeLinesOf(data.programme, { host: host?.assignedName || host?.roleName || null, setup: data.setupPlan?.responsible ?? null })
    : { lines: [], untimed: [] };
  const programmeHtml = programmeLines.lines.length || programmeLines.untimed.length ? `
    <section class="block part programme-part" data-part="programme" style="--tint: var(--tint-programme);">
      <table class="programme-table">
        <colgroup><col class="time-col" /><col /><col class="who-col" /><col class="note-col" /></colgroup>
        <thead>
          <tr><th colspan="4" class="band-cell">${band('Programme', 'in time order')}</th></tr>
          ${programmeLines.lines.length ? '<tr class="cols"><th>Time</th><th>Moment</th><th>Who</th><th>Note</th></tr>' : ''}
        </thead>
        <tbody>
          ${programmeLines.lines.map((line) => `<tr data-programme-row><td class="time">${s(line.time)}</td><td>${s(line.moment)}</td><td${line.whoNotSet ? ' class="quiet"' : ''}>${s(line.who)}</td><td class="quiet">${s(line.note)}</td></tr>`).join('')}
        </tbody>
      </table>
      ${programmeLines.untimed.length ? `<p class="notes" data-programme-untimed>No time set: ${programmeLines.untimed.map((u) => s(u)).join('; ')}</p>` : ''}
    </section>
  ` : '';

  // ── 4. Kitchen, the left column ─────────────────────────────────────────────────────────────────
  // SCRUM-1098 (BEO redesign F1; BUILD_PLAN.md 5.1, D13, D16, D17, D19, D20, D6, D8): the Kitchen
  // prints from the one kitchen builder the Kitchen sheet prints from (server/lib/beoKitchenLines.ts),
  // so the two papers never name the same food differently: one line per dish, its name left and a
  // bold "× 2" right; the same dish in a list and at a time added up, a set dish and an extra of it
  // included, its note under it ("3 of them: no chilli"); a dish of its own time under "At 16:00";
  // no "1x", no SET or EXTRA badge, no amount or mark, no set-menu box; a set menu's slot labels only
  // until every choice of it has a kitchen name (R6), then its kitchen names and portions; a choice
  // not made in bold; the adults' own list, "Adults eat the kids' menu", "No adults' food" or, in bold,
  // "Adults' food not chosen yet"; each menu's heading keeps its guests and serving time (D18).
  // The party's one allergy (shared/beoAllergy.ts) opens the Kitchen, before its notes, and, with the
  // menu's heading, opens every page the Kitchen runs onto: the allergy is the head of the Kitchen's
  // frame and each menu's heading the head of its own table, which Chromium repeats on each page.
  // The kitchen set to Not Needed says so in the words it printed before; no kitchen plan, or one
  // with nothing on it, prints no Kitchen at all (SCRUM-978: nothing is inferred).
  const kitchenRows = (list: KitchenList, emptyWords: string | null) => kitchenRowsHtml(list, emptyWords, s);
  const kitchenMenuTable = (menu: KitchenMenu, attrs: string) => `
      <table class="kitchen-menu" ${attrs}>
        <colgroup><col /><col class="count-col" /></colgroup>
        <thead><tr><th colspan="2"><h3 data-menu-heading>${s(menu.title)}${menu.facts.length ? `<span class="menu-facts"> · ${s(menu.facts.join(' · '))}</span>` : ''}</h3></th></tr></thead>
        <tbody>${kitchenRows(menu, menu.emptyWords)}</tbody>
      </table>`;
  const adultsHtml = (() => {
    const adults = kitchen.adults;
    if (!adults) return '';
    if (adults.mode === 'own') return kitchenMenuTable(adults.menu, 'data-menu="adults" data-adults="own"');
    const served = adults.servedAt ? ` · served ${s(adults.servedAt)}` : '';
    return `<p class="adults-line${adults.bold ? ' bold' : ''}" data-adults="${adults.mode}">${s(adults.line)}${served}</p>`;
  })();
  const allergyHtml = allergyBandHtml(kitchen.allergy, 'allergy', s);
  // SCRUM-1030, the brief: the Kitchen Notes print at the top of the Kitchen, before the menus, as
  // written, and only with the kitchen needed, as before; empty, nothing.
  const kitchenNotes = kitchen.kitchenNotes
    ? `<p class="notes kitchen-notes" data-kitchen-notes><span class="note-label">Kitchen notes:</span> ${s(kitchen.kitchenNotes)}</p>`
    : '';
  const kitchenHtml = kitchen.printsKitchen ? `
    <section class="block part kitchen-part" data-part="kitchen" style="--tint: var(--tint-kitchen);">
      ${band('Kitchen', '', kitchen.food === 'not_needed' ? ' <span class="badge-outline" data-no-food>Not Needed</span>' : '')}
      <div class="block-body">
      <table class="kitchen-frame" data-kitchen-frame>
        <thead><tr><th>${allergyHtml}</th></tr></thead>
        <tbody><tr><td>
          ${kitchenNotes}
          ${kitchen.kids ? kitchenMenuTable(kitchen.kids, 'data-menu="kids"') : ''}
          ${adultsHtml}
        </td></tr></tbody>
      </table>
      </div>
    </section>` : '';

  // ── 5. The right column: Setup, Bar, Entertainment, Cake, Notes ─────────────────────────────────
  // SCRUM-978: a block with nothing to print prints no heading.
  const setup = data.setupPlan;
  const setupHasText = !!setup && !!(setup.readyBy || setup.responsible || setup.tasks?.length || setup.notes);
  const taskWords = (setup?.tasks ?? []).map((task) => [task.itemLabel, task.notes ? `(${task.notes})` : ''].filter(Boolean).join(' ')).filter(Boolean);
  const setupHtml = setupHasText || data.decoration ? `
    <section class="block part box" data-part="setup" style="--tint: var(--tint-setup);">
      ${band('Setup', setup?.readyBy ? `ready by ${setup.readyBy}` : '')}
      <div class="block-body lines">
        <div class="info-item"><span class="info-label">Who sets up:</span>${setup?.responsible ? `<span class="info-value">${s(setup.responsible)}</span>` : `<span class="info-value quiet">${NOT_SET}</span>`}</div>
        ${fact('Decoration', data.decoration)}
        ${taskWords.length ? `<div class="info-item" data-setup-tasks><span class="info-label">Tasks:</span><span class="info-value">${s(taskWords.join(' · '))}</span></div>` : ''}
        ${setup?.notes ? `<p class="notes">${s(setup.notes)}</p>` : ''}
      </div>
    </section>
  ` : '';

  // SCRUM-1098 (F2, D16, D19): the Bar from the same builder: "Lemonade × 6", a drink of its own time
  // under "At 15:00", its note under it; no badge, amount or mark. The serving time on its band.
  const bar = kitchen.bar;
  const barHtml = bar ? `
    <section class="block part box" data-part="bar" style="--tint: var(--tint-bar);">
      ${band('Bar', bar.servedAt ? `served ${bar.servedAt}` : '')}
      <div class="block-body">
        ${bar.times.some((t) => t.lines.length) ? `<table class="kitchen-menu bar-list" data-bar-list><colgroup><col /><col class="count-col" /></colgroup><tbody>${kitchenRows(bar, null)}</tbody></table>` : ''}
      </div>
    </section>
  ` : '';

  // Each activity of the one list, in time order: its time (none: said so, never given one), its
  // name with "Outside company" (D28) and "On the POS bill" (D26 B), its own note under its name, and
  // its people (SCRUM-1032: one or several, "2 × Animator" for a role with its number). The Program and
  // the Activities text of Event Info print here (they printed in Event Details).
  const acts = beoPdfActsOf(data.programme);
  // The people's column only when an act names someone.
  const actsHavePeople = acts.some((a) => !!a.people.trim());
  const entertainmentHtml = acts.length || data.programName || data.activities ? `
    <section class="block part box" data-part="entertainment" style="--tint: var(--tint-entertainment);">
      ${band('Entertainment')}
      <div class="block-body">
      ${acts.length ? `
        <table class="list-table">
          <colgroup><col class="time-col" /><col />${actsHavePeople ? '<col style="width: 34%;" />' : ''}</colgroup>
          <tbody>
            ${acts.map((a) => `<tr>
                <td class="time">${a.time ? s(a.time) : '<span class="quiet">No time set</span>'}</td>
                <td>${s([a.name, ...a.marks].join(' · '))}${a.note ? `<div class="act-note" data-act-note>${s(a.note)}</div>` : ''}</td>
                ${actsHavePeople ? `<td data-act-people>${s(a.people)}</td>` : ''}
              </tr>`).join('')}
          </tbody>
        </table>
      ` : ''}
      ${data.programName || data.activities ? `<div class="lines">
        ${fact('Program', data.programName)}
        ${fact('Activities', data.activities)}
      </div>` : ''}
      </div>
    </section>
  ` : '';

  // The cake (D12, D16: no price and no INCL or EXTRA): what it is, how many, its notes; its time on
  // the band; and the event's own cake notes. Shown when it showed before: with a kitchen plan whose
  // kitchen is needed (the editor hides the cake when the kitchen is Not Needed). The Programme keeps
  // the cake moment.
  const cake = kitchen.cake;
  const eventCakeNotes = kitchen.food === 'needed' ? data.cakeNotes : undefined;
  const cakeHtml = cake || eventCakeNotes ? `
    <section class="block part box" data-part="cake" style="--tint: var(--tint-cake);">
      ${band('Cake', cake?.time ?? '')}
      <div class="block-body lines">
        ${cake ? `<p data-cake>${s(kitchenCakeWords(cake))}</p>` : ''}
        ${eventCakeNotes ? `<p class="notes"><span class="note-label">Cake notes:</span> ${s(eventCakeNotes)}</p>` : ''}
      </div>
    </section>
  ` : '';

  // The notes as written (a note may carry an amount the family agreed: the owner's answer of 19
  // November; it is the family's words, not the paper's money). The allergy is not repeated here: it
  // is the band under the party's facts and the top of the Kitchen (D8, E11).
  // SCRUM-1138: the reminders (not billed) under their own label, one a line, in the record's words.
  const reminders = beoPdfRemindersOf(pd?.items);
  const notesSection = [
    data.specialRequests ? { title: 'Special Requests', content: data.specialRequests } : null,
    reminders.length ? { title: BEO_REMINDERS_TITLE, content: reminders.join('\n') } : null,
    pd?.notes ? { title: 'POS notes', content: pd.notes } : null,
  ].filter(Boolean) as { title: string; content: string }[];
  const notesHtml = notesSection.length ? `
    <section class="block part box" data-part="notes" style="--tint: var(--tint-notes);">
      ${band('Notes')}
      <div class="block-body">
      ${notesSection.map(n => `
        <div class="note-block">
          <p class="note-title">${s(n.title)}</p>
          <p class="note-text">${s(n.content)}</p>
        </div>
      `).join('')}
      </div>
    </section>
  ` : '';

  const logoDataUrl = await getLogoAsDataUrl(data.branchLogoUrl);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    ${beoPrintTokensCss()}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${BEO_FONT_STACK};
      font-size: 11px;
      line-height: 1.3;
      color: var(--ink);
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    td, p, .info-value, h3 { overflow-wrap: break-word; word-break: normal; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      border-bottom: 2px solid var(--ink);
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .header-left { display: flex; align-items: flex-end; gap: 12px; min-width: 0; }
    .logo img { max-height: 44px; max-width: 96px; }
    .kicker { font-size: 10px; font-weight: 600; color: var(--muted); }
    .event-title { font-size: 19px; font-weight: 700; line-height: 1.25; color: var(--ink); }
    .event-when { font-size: 12px; font-weight: 700; color: var(--ink); }
    .branch-info { text-align: right; flex: 0 0 auto; max-width: 38%; }
    .branch-name { font-size: 12px; font-weight: 700; color: var(--ink); }
    .branch-address { font-size: 9px; color: var(--muted); }
    .generated { font-size: 9px; color: var(--muted); margin-top: 1px; }
    .block { border: 1px solid var(--ink); border-radius: 6px; margin-bottom: 8px; background: #fff; }
    .part { break-inside: auto; }
    .box { break-inside: auto; }
    .band {
      display: flex; align-items: center; gap: 8px; min-height: 22px; padding: 2px 8px;
      background: var(--tint); border-bottom: 1px solid var(--ink); border-radius: 5px 5px 0 0;
      break-after: avoid; page-break-after: avoid;
    }
    .band-aside { margin-left: auto; font-size: 10px; font-weight: 600; color: var(--ink); white-space: nowrap; }
    h2 {
      font-size: 12px; font-weight: 700; color: var(--ink); letter-spacing: 0.2px;
      break-after: avoid; page-break-after: avoid;
    }
    h3 {
      font-size: 11px; font-weight: 700; color: var(--ink); margin: 6px 0 2px 0;
      break-after: avoid; page-break-after: avoid;
    }
    .block-body { padding: 4px 8px 6px; }
    .lines > * + * { margin-top: 2px; }
    .badge-outline { font-size: 9px; font-weight: 600; color: var(--muted); border: 1px solid var(--rule); padding: 0 4px; border-radius: 2px; margin-left: 6px; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 16px; }
    .info-grid .wide { grid-column: 1 / -1; }
    .info-item { font-size: 11px; min-width: 0; }
    .info-label { font-weight: 700; color: var(--ink); margin-right: 4px; }
    .info-value { color: var(--ink); }
    .quiet { color: var(--muted); }
    .allergy-icon { width: 14px; height: 14px; vertical-align: -2px; margin-right: 4px; flex: none; }
    .allergy-band, .allergy { display: flex; gap: 8px; align-items: baseline; border: 2px solid var(--ink); border-radius: 6px; background: var(--tint-allergy); padding: 4px 8px; font-weight: 700; color: var(--ink); }
    .allergy-band { margin-top: 6px; font-size: 12px; }
    .allergy { margin: 0 0 6px 0; font-size: 11px; }
    .allergy-label { flex: none; padding-right: 8px; border-right: 1px solid var(--ink); white-space: nowrap; }
    .allergy-text { white-space: pre-wrap; overflow-wrap: break-word; min-width: 0; }
    .allergy-band.none, .allergy.none { border-style: dashed; border-color: var(--muted); background: #fff; color: var(--muted); font-weight: 600; }
    .allergy-band.none .allergy-label, .allergy.none .allergy-label { border-right-color: var(--muted); }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .programme-table, .list-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .programme-table .band-cell { padding: 0; text-align: left; font-weight: normal; }
    .programme-table .time-col { width: 46px; }
    .programme-table .who-col { width: 26%; }
    .programme-table .note-col { width: 30%; }
    .programme-table tr.cols th { font-size: 9px; font-weight: 700; color: var(--muted); text-align: left; padding: 3px 8px 2px; border-bottom: 1px solid var(--rule); }
    .programme-table td { padding: 2px 8px; font-size: 11px; vertical-align: top; border-top: 1px solid var(--hairline); }
    .programme-table tbody tr:first-child td { border-top: none; }
    td.time { font-weight: 700; white-space: nowrap; }
    .list-table .time-col { width: 64px; }
    .list-table td { padding: 1px 4px 1px 0; font-size: 11px; vertical-align: top; border-top: 1px solid var(--hairline); }
    .list-table tr:first-child td { border-top: none; }
    .notes { margin-top: 4px; padding: 3px 6px; border-left: 2px solid var(--rule); font-size: 10px; white-space: pre-wrap; }
    .kitchen-notes { margin: 0 0 4px 0; padding: 0; border-left: none; font-size: 11px; }
    .note-label { font-weight: 700; color: var(--ink); }
    .arrival { margin-top: 2px; }
    .act-note { color: var(--muted); font-size: 10px; font-style: italic; margin-top: 1px; white-space: pre-wrap; }
    .plain { font-size: 11px; color: var(--muted); }
    .kitchen-frame { width: 100%; border-collapse: collapse; }
    .kitchen-frame > thead > tr > th, .kitchen-frame > tbody > tr > td { padding: 0; text-align: left; font-weight: normal; vertical-align: top; }
    .kitchen-frame > tbody > tr { break-inside: auto; page-break-inside: auto; }
    .kitchen-menu { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 2px 0 6px 0; }
    .kitchen-menu th { text-align: left; font-weight: normal; padding: 0; }
    .kitchen-menu .count-col { width: 44px; }
    .kitchen-menu td { padding: 1px 0; font-size: 11px; vertical-align: top; border-top: 1px solid var(--hairline); overflow-wrap: break-word; }
    .kitchen-menu tbody tr:first-child td { border-top: 1px solid var(--rule); }
    .kitchen-menu tbody tr:last-child td { border-bottom: 1px solid var(--rule); }
    .kitchen-menu td.count { text-align: right; font-weight: 700; font-size: 12px; white-space: nowrap; }
    .kitchen-menu .dish-note { padding-left: 12px; color: var(--muted); font-style: italic; font-size: 10px; }
    .kitchen-menu td.at-time { font-weight: 700; color: var(--ink); padding-top: 4px; }
    .kitchen-menu tr[data-kitchen-at] { break-after: avoid; page-break-after: avoid; }
    .kitchen-menu td.open-choice { font-weight: 700; color: var(--ink); }
    .bar-list { margin: 0; }
    .bar-list tbody tr:first-child td { border-top: none; }
    .menu-facts { font-weight: normal; font-size: 10px; color: var(--ink); }
    .adults-line { font-size: 11px; color: var(--ink); margin: 4px 0 0; }
    .adults-line.bold { font-weight: 700; color: var(--ink); }
    .note-block { margin-bottom: 4px; }
    .note-title { font-weight: 700; font-size: 10px; color: var(--muted); break-after: avoid; }
    .note-text { font-size: 11px; white-space: pre-wrap; }
    .columns { display: flex; gap: 10px; align-items: flex-start; }
    .col-left { flex: 0 0 54%; min-width: 0; }
    .col-right { flex: 1 1 0; min-width: 0; }
  </style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      ${logoDataUrl ? `<div class="logo"><img src="${logoDataUrl}" alt="Logo" /></div>` : ''}
      <div style="min-width: 0;">
        <div class="kicker">Staff BEO${data.status ? ` · <span class="status">${s(data.status)}</span>` : ''}</div>
        <div class="event-title">${s(data.eventTitle)}</div>
        ${when ? `<div class="event-when" data-when>${s(when)}</div>` : ''}
      </div>
    </div>
    <div class="branch-info">
      ${data.branchName ? `<div class="branch-name">${s(data.branchName)}</div>` : ''}
      ${data.branchAddress ? `<div class="branch-address">${s(data.branchAddress)}</div>` : ''}
      ${printed ? `<div class="generated">Printed ${s(printed)}</div>` : ''}
    </div>
  </div>

  ${partyHtml}

  ${programmeHtml}

  <div class="columns">
    ${kitchenHtml ? `<div class="col-left">
      ${kitchenHtml}
    </div>` : ''}
    <div class="col-right">
      ${setupHtml}
      ${barHtml}
      ${entertainmentHtml}
      ${cakeHtml}
      ${notesHtml}
    </div>
  </div>
</body>
</html>`;
  return html;
}

/** The Staff BEO's and the Kitchen sheet's PDF: A4, backgrounds printed, the footer on every page. */
async function beoPrintPdf(html: string, footerTemplate: string): Promise<Buffer> {
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });

    // SCRUM-1028: every page's foot names the party and its page ("Page 2 of 3"), so a loose
    // second page of a long order is known; the bottom margin leaves it room.
    const pdfUint8Array = await page.pdf({
      format: "A4",
      margin: {
        top: "15mm",
        right: "15mm",
        bottom: "18mm",
        left: "15mm",
      },
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate,
    });

    return Buffer.from(pdfUint8Array);
  } finally {
    await browser.close();
  }
}

export async function generateBeoPdf(data: BeoPdfData): Promise<Buffer> {
  return beoPrintPdf(await beoPdfHtml(data), beoPdfFooterTemplate(data));
}

// ── The Kitchen sheet (SCRUM-1098, F3; BUILD_PLAN.md 2.7 and 5.2, V3) ──────────────────────────────

/**
 * The line Chromium prints at the foot of every page of the Kitchen sheet: the paper, the party, when
 * it was printed on the park's clock, and "Page n of m".
 */
export function beoKitchenSheetFooterTemplate(data: Pick<BeoPdfData, "eventTitle" | "printedAt" | "parkTimeZone">): string {
  const printed = parkPrintedWordsOf(data.printedAt ?? new Date(), data.parkTimeZone);
  return `<div style="width: 100%; padding: 0 15mm; font-size: 8px; color: ${BEO_PRINT_INK.muted}; font-family: ${BEO_FONT_STACK}; display: flex; justify-content: space-between; gap: 12px;">
    <span>Kitchen sheet &middot; ${escapeText(data.eventTitle || "")}${printed ? ` &middot; printed ${escapeText(printed)}` : ""} &middot; ${escapeText(BEO_PRINT_TINTS_NOTE)}</span>
    <span style="white-space: nowrap;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;
}

/** What the Kitchen sheet says when there is nothing for the kitchen to cook. */
export const KITCHEN_SHEET_NO_PLAN = "Nothing for the kitchen on this BEO yet.";

/**
 * The Kitchen sheet as HTML, before Chromium prints it (SCRUM-1098, F3; V3; the approved look is
 * boards/Print-KitchenSheet.dc.html): the Staff BEO's Kitchen block in large type for the pass, from
 * the SAME kitchen builder (server/lib/beoKitchenLines.ts), so the two papers never name the same food
 * differently:
 *   1. "Kitchen sheet", the party's name, its day, room and times; the planned guests and the ones who
 *      may come;
 *   2. the party's one allergy first, in full, under a heavy black border (D8), and at the top of every
 *      page the sheet runs onto;
 *   3. the Kitchen notes before the dishes (E14);
 *   4. the serving times: the kids' menu, the adults' menu and the cake, in clock order (the drinks are
 *      the Staff BEO's Bar and the bar slip's, as the board draws it);
 *   5. the kids' menu and the adults' menu, "dish × count" only (D13, D19), each heading with its
 *      guests and serving time (D18), repeated on the next page with the menu; a choice not made and
 *      "Adults' food not chosen yet" in bold.
 * No prices, no slot labels once the set menu has its kitchen names (R6), no badges (D16).
 */
export async function beoKitchenSheetHtml(data: BeoPdfData): Promise<string> {
  const s = (str: string) => DOMPurify.sanitize(str);
  const kitchen = beoKitchenBlockOf(data);
  const locationDisplay = data.locationText || data.location || '';
  const when = [beoEventDayWords(data.eventDate), locationDisplay, beoTimesWords(data)].filter(Boolean).join(' · ');
  const guests = [
    data.numChildren ? `${data.numChildren} ${data.numChildren === 1 ? 'kid' : 'kids'}` : '',
    data.numAdults ? `${data.numAdults} ${data.numAdults === 1 ? 'adult' : 'adults'}` : '',
  ].filter(Boolean).join(' · ');
  const extra = expectedExtraWordsOf(data);

  const rows = (list: KitchenList, emptyWords: string | null) => kitchenRowsHtml(list, emptyWords, s);
  // Each menu is a table whose head is its band (title, guests, serving time), so the band opens every
  // page the menu runs onto.
  const menuTable = (menu: KitchenMenu, attrs: string) => `
    <table class="sheet-menu" ${attrs}>
      <colgroup><col /><col class="count-col" /></colgroup>
      <thead><tr><th colspan="2"><div class="sheet-band"><h2 data-menu-heading>${s(menu.title)}</h2>${menu.facts.length ? `<span class="band-aside">${s(menu.facts.join(' · '))}</span>` : ''}</div></th></tr></thead>
      <tbody>${rows(menu, menu.emptyWords)}</tbody>
    </table>`;
  const adults = kitchen.adults;
  const adultsHtml = !adults
    ? ''
    : adults.mode === 'own'
      ? menuTable(adults.menu, 'data-menu="adults" data-adults="own"')
      : `<p class="sheet-line${adults.bold ? ' bold' : ''}" data-adults="${adults.mode}">${s(adults.line)}${adults.servedAt ? ` · served ${s(adults.servedAt)}` : ''}</p>`;
  // The board's three serving times (kids, adults, cake), in clock order; the drinks are not the kitchen's.
  // The cake is on this sheet only here, so a cake with no time of its own is still listed, last, "No time
  // set", with its count (the kitchen slip prints it either way); it is never given a time.
  const cake = kitchen.cake;
  const times: { key: string; label: string; time: string | null; detail: string | null }[] = [
    ...kitchen.times.filter((t) => t.key !== 'bar'),
    ...(cake && !cake.time ? [{ key: 'cake', label: 'Cake', time: null, detail: kitchenCakeWords(cake) }] : []),
  ];
  const timesHtml = times.length ? `
    <div class="sheet-times" data-sheet-times style="grid-template-columns: repeat(${times.length}, minmax(0, 1fr));">
      ${times.map((t) => `<div class="sheet-time" data-time="${t.key}"><div class="sheet-time-label">${s(t.label)}</div>${t.time ? `<div class="sheet-time-at">${s(t.time)}</div>` : '<div class="sheet-time-at none">No time set</div>'}${t.detail ? `<div class="sheet-time-detail">${s(t.detail)}</div>` : ''}</div>`).join('')}
    </div>` : '';
  const kitchenNotesHtml = kitchen.kitchenNotes ? `
    <section class="sheet-notes" data-kitchen-notes>
      <h2>Kitchen notes</h2>
      <p>${s(kitchen.kitchenNotes)}</p>
    </section>` : '';
  const nothing = kitchen.food === 'not_needed'
    ? `<p class="sheet-line bold" data-no-food>${s(NO_FOOD_FOR_PARTY)}</p>`
    : kitchen.food === 'no_plan' || (!kitchen.kids && !adults && !kitchen.kitchenNotes && !cake)
      ? `<p class="sheet-line" data-no-plan>${s(KITCHEN_SHEET_NO_PLAN)}</p>`
      : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    ${beoPrintTokensCss()}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: ${BEO_FONT_STACK};
      font-size: 16px;
      line-height: 1.3;
      color: var(--ink);
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    td, p, h2, .allergy-text { overflow-wrap: break-word; word-break: normal; }
    .sheet-header { display: flex; align-items: flex-end; gap: 16px; padding-bottom: 8px; margin-bottom: 12px; border-bottom: 3px solid var(--ink); }
    .sheet-header .left { flex: 1 1 auto; min-width: 0; }
    .sheet-header .right { flex: none; text-align: right; }
    .kicker { font-size: 14px; font-weight: 700; }
    .sheet-title { font-size: 26px; font-weight: 700; line-height: 1.25; }
    .sheet-when { font-size: 16px; font-weight: 700; }
    .sheet-guests { font-size: 18px; font-weight: 700; }
    .sheet-extra { font-size: 14px; }
    .frame { width: 100%; border-collapse: collapse; }
    .frame > thead > tr > th, .frame > tbody > tr > td { padding: 0; text-align: left; font-weight: normal; vertical-align: top; }
    .frame > tbody > tr { break-inside: auto; page-break-inside: auto; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .allergy-icon { width: 26px; height: 26px; vertical-align: -5px; margin-right: 8px; flex: none; }
    .sheet-allergy { display: flex; gap: 16px; align-items: center; min-height: 64px; padding: 8px 16px; margin-bottom: 12px; border: 4px solid var(--ink); border-radius: 8px; background: var(--tint-allergy); }
    .sheet-allergy .allergy-label { flex: none; font-size: 22px; font-weight: 700; padding-right: 16px; border-right: 2px solid var(--ink); white-space: nowrap; }
    .sheet-allergy .allergy-text { font-size: 20px; font-weight: 700; white-space: pre-wrap; min-width: 0; }
    .sheet-allergy.none { border-style: dashed; border-color: var(--muted); background: #fff; color: var(--muted); }
    .sheet-allergy.none .allergy-label { border-right-color: var(--muted); }
    .frame > tbody > tr > td > * + * { margin-top: 12px; }
    .sheet-notes { border: 2px solid var(--ink); border-radius: 8px; padding: 8px 16px; break-inside: avoid; }
    .sheet-notes h2 { font-size: 16px; font-weight: 700; }
    .sheet-notes p { font-size: 20px; font-weight: 700; white-space: pre-wrap; margin-top: 2px; }
    .sheet-times { display: grid; gap: 12px; break-inside: avoid; }
    .sheet-time { border: 2px solid var(--ink); border-radius: 8px; padding: 6px 14px; }
    .sheet-time-label { font-size: 15px; font-weight: 700; }
    .sheet-time-at { font-size: 32px; font-weight: 700; line-height: 1.2; }
    .sheet-time-at.none { font-size: 20px; line-height: 1.9; color: var(--muted); }
    .sheet-time-detail { font-size: 14px; }
    .sheet-menu { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; border: 2px solid var(--ink); border-radius: 8px; }
    .sheet-menu th { padding: 0; text-align: left; font-weight: normal; }
    .sheet-band { display: flex; align-items: center; gap: 12px; min-height: 38px; padding: 4px 16px; background: var(--tint-kitchen); border-bottom: 2px solid var(--ink); border-radius: 6px 6px 0 0; }
    .sheet-band h2 { font-size: 18px; font-weight: 700; }
    .band-aside { margin-left: auto; font-size: 16px; font-weight: 700; white-space: nowrap; }
    .sheet-menu .count-col { width: 96px; }
    .sheet-menu td { padding: 4px 16px; font-size: 22px; line-height: 1.25; vertical-align: top; border-top: 1px solid var(--rule); }
    .sheet-menu tbody tr:first-child td { border-top: none; }
    .sheet-menu td.count { text-align: right; font-size: 26px; line-height: 1.15; font-weight: 700; white-space: nowrap; }
    .sheet-menu .dish-note { padding-left: 16px; font-size: 18px; font-style: italic; color: var(--muted); }
    .sheet-menu td.at-time { font-size: 18px; font-weight: 700; padding-top: 8px; }
    .sheet-menu tr[data-kitchen-at] { break-after: avoid; page-break-after: avoid; }
    .sheet-menu td.open-choice { font-weight: 700; }
    .sheet-menu td.plain { color: var(--muted); }
    .sheet-line { font-size: 20px; }
    .sheet-line.bold { font-weight: 700; }
    .badge-outline { font-size: 14px; font-weight: 700; border: 2px solid var(--ink); border-radius: 4px; padding: 0 6px; }
  </style>
</head>
<body>
  <div class="sheet-header">
    <div class="left">
      <div class="kicker">Kitchen sheet${kitchen.food === 'not_needed' ? ' <span class="badge-outline">Not Needed</span>' : ''}</div>
      <div class="sheet-title">${s(data.eventTitle)}</div>
      ${when ? `<div class="sheet-when" data-when>${s(when)}</div>` : ''}
    </div>
    ${guests || extra ? `<div class="right">
      ${guests ? `<div class="sheet-guests" data-guests>${s(guests)}</div>` : ''}
      ${extra ? `<div class="sheet-extra" data-fact="expected-extra">${s(extra)} may come</div>` : ''}
    </div>` : ''}
  </div>
  <table class="frame" data-kitchen-frame>
    <thead><tr><th>${allergyBandHtml(kitchen.allergy, 'sheet-allergy', s)}</th></tr></thead>
    <tbody><tr><td>
      ${kitchenNotesHtml}
      ${timesHtml}
      ${kitchen.kids ? menuTable(kitchen.kids, 'data-menu="kids"') : ''}
      ${adultsHtml}
      ${nothing}
    </td></tr></tbody>
  </table>
</body>
</html>`;
}

export async function generateBeoKitchenPdf(data: BeoPdfData): Promise<Buffer> {
  return beoPrintPdf(await beoKitchenSheetHtml(data), beoKitchenSheetFooterTemplate(data));
}
