import { useToast } from "@/hooks/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

/** How long a notice stays when nobody touches it; an error stays a little longer to be read. */
const NOTICE_MS = 4000
const ERROR_NOTICE_MS = 6000

/**
 * SCRUM-1203 — a notice never stands between staff and the Charge button: it
 * is drawn at the top of the screen, goes by itself after four seconds, and a
 * tap anywhere on it (or on its cross) closes it at once.
 */
export function Toaster() {
  const { toasts, dismiss } = useToast()

  return (
    <ToastProvider duration={NOTICE_MS}>
      {toasts.map(function ({ id, title, description, action, ...props }) {
        return (
          <Toast
            key={id}
            duration={props.variant === "destructive" ? ERROR_NOTICE_MS : undefined}
            {...props}
            onClick={() => dismiss(id)}
            data-testid="notice"
          >
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
