import * as React from "react";
import { cn } from "../../lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "focus-ring h-10 w-full rounded-md border border-admin-line bg-black/20 px-3 text-sm text-admin-text placeholder:text-admin-muted",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";
