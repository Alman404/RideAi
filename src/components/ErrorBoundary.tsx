import React from 'react';
import { Button, Card } from './ui/Primitives';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMsg = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed.error && parsed.operationType) {
        displayMsg = `Firestore ${parsed.operationType} failed${parsed.path ? ` (${parsed.path})` : ''}: ${parsed.error}`;
      }
    } catch {
      // Non-JSON error message
    }
    return { hasError: true, message: displayMsg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#fcf9f8] flex items-center justify-center p-6">
          <Card className="max-w-lg w-full p-6 space-y-4">
            <h1 className="font-display text-xl font-bold text-[#111111]">
              Something went wrong
            </h1>
            <p className="text-sm text-neutral-600 break-words">{this.state.message}</p>
            <Button
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              Reload App
            </Button>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
