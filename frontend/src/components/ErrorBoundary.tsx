import React from "react";
import { Button, GlassCard } from "@/components/ui";

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackTitle?: string },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; fallbackTitle?: string }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "An unexpected rendering error occurred.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <GlassCard className="p-6 max-w-xl mx-auto my-8 space-y-3">
          <h2 className="text-base font-semibold text-rose-700">
            {this.props.fallbackTitle || "Unable to render this view"}
          </h2>
          <p className="text-sm text-slate-600">{this.state.message}</p>
          <Button
            size="sm"
            onClick={() => this.setState({ hasError: false, message: "" })}
          >
            Try again
          </Button>
        </GlassCard>
      );
    }
    return this.props.children;
  }
}
