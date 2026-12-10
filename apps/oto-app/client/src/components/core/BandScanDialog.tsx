import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { bandScanView, type BandScanReading } from "@shared/bandScan";

/**
 * SCRUM-1221 — Check-ins' "Scan wristband": a child's band read as the till
 * shows it (the band, the drop-off or nanny stay, the ticket). Read only: the
 * window offers no action. The scan arrives by the phone's back camera (the
 * band's QR), by typing the code printed under the QR, or from a scanner that
 * types into the same field and ends with Enter.
 */

const READER_ID = "band-scan-reader";
const NO_CODE = "Scan the wristband's QR, or type the code printed under it (for example T1-7KMQ4X).";
const NO_PARK = "Choose a park first: the wristband is looked up at the park you are working in.";

type Reading = BandScanReading & { timeZone?: string };

export function BandScanDialog({ open, onOpenChange, branchId, fetchWithAuth }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string | null | undefined;
  fetchWithAuth: (url: string, options?: RequestInit) => Promise<Response>;
}) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const scanner = useRef<Html5Qrcode | null>(null);

  const stopCamera = async () => {
    const current = scanner.current;
    scanner.current = null;
    setCameraOn(false);
    if (!current) return;
    try {
      await current.stop();
      current.clear();
    } catch {
      // The camera may not have started.
    }
  };

  useEffect(() => {
    if (!open) {
      void stopCamera();
      setCode("");
      setReading(null);
      setProblem(null);
    }
    return () => { void stopCamera(); };
  }, [open]);

  const lookUp = async (raw: string) => {
    const band = raw.trim();
    setReading(null);
    if (!branchId) return setProblem(NO_PARK);
    if (!band) return setProblem(NO_CODE);
    setProblem(null);
    setLoading(true);
    try {
      const res = await fetchWithAuth(`/api/core/band-scan?${new URLSearchParams({ branchId, band })}`);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setProblem(typeof body?.message === "string" ? body.message : "The wristband could not be looked up. Check the connection and scan again.");
        return;
      }
      setReading(body as Reading);
    } catch {
      setProblem("The wristband could not be looked up. Check the connection and scan again.");
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    await stopCamera();
    setProblem(null);
    setCameraOn(true);
    // The reader's element is drawn first, then the camera is started into it.
    await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const reader = new Html5Qrcode(READER_ID);
      scanner.current = reader;
      await reader.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 }, aspectRatio: 1.0 },
        (decoded) => {
          setCode(decoded);
          void stopCamera();
          void lookUp(decoded);
        },
        () => {
          // No code in this frame: keep looking.
        },
      );
    } catch {
      await stopCamera();
      setProblem("The camera could not start. Allow camera access, or type the code printed under the QR.");
    }
  };

  const view = reading?.status === "ok" ? bandScanView(reading.answer, reading.timeZone || "Asia/Bangkok", Date.now()) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-band-scan">
        <DialogHeader>
          <DialogTitle>Scan wristband</DialogTitle>
          <DialogDescription>See a child's drop-off, nanny and ticket details, as the till shows them. Nothing is changed here.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {!branchId && <p role="status" className="text-sm rounded border border-amber-400 p-2" data-testid="text-band-scan-no-park">{NO_PARK}</p>}
          {cameraOn && (
            <div className="space-y-2">
              <div id={READER_ID} className="w-full aspect-square overflow-hidden rounded-lg bg-black [&_video]:object-cover [&_video]:w-full [&_video]:h-full" />
              <Button variant="outline" className="w-full" onClick={() => void stopCamera()} data-testid="button-band-scan-camera-stop">Stop camera</Button>
            </div>
          )}
          {!cameraOn && (
            <Button variant="outline" className="w-full" onClick={() => void startCamera()} data-testid="button-band-scan-camera">
              <Camera className="h-4 w-4 mr-2" />
              Scan with camera
            </Button>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void lookUp(code);
            }}
          >
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Code under the QR, e.g. T1-7KMQ4X"
              autoComplete="off"
              autoCapitalize="characters"
              aria-label="Wristband code"
              data-testid="input-band-scan-code"
            />
            <Button type="submit" disabled={loading} data-testid="button-band-scan-lookup">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span className="ml-1">{loading ? "Looking up" : "Look up"}</span>
            </Button>
          </form>
          {problem && <p role="alert" className="text-sm text-destructive" data-testid="text-band-scan-problem">{problem}</p>}
          {reading && reading.status !== "ok" && (
            <p role="status" className="text-sm rounded border border-amber-400 p-2" data-testid="text-band-scan-unavailable">{reading.message}</p>
          )}
          {view && "message" in view && (
            <p role="status" className="text-sm rounded border border-amber-400 p-2" data-testid="text-band-scan-not-found">{view.message}</p>
          )}
          {view && !("message" in view) && (
            <div className="space-y-3" data-testid="band-scan-result">
              <div>
                <p className="text-lg font-semibold" data-testid="text-band-scan-name">{view.title}</p>
                <p className="text-sm text-muted-foreground">{view.subtitle}</p>
              </div>
              {view.sections.map((section) => (
                <div key={section.id} className="rounded-lg border p-3" data-testid={`band-scan-section-${section.id}`}>
                  <p className="font-medium mb-2">{section.heading}</p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    {section.rows.map((row) => (
                      <div key={row.label}>
                        <dt className="text-muted-foreground">{row.label}</dt>
                        <dd className={`font-medium${row.warn ? " text-amber-700 dark:text-amber-400" : ""}`}>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
              {view.notes.map((note) => (
                <p key={note} className="text-sm text-muted-foreground">{note}</p>
              ))}
            </div>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
