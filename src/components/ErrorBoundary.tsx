import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

import { logger } from '../utils/logger'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logger.error('React error boundary caught an error:', error, errorInfo.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="widget w-full max-w-md" role="alert">
          <h1 className="dialog-title">Something went wrong</h1>
          <p className="mt-2 text-sm text-ink-secondary">
            The dashboard stopped unexpectedly. Your pages and widgets are still saved.
          </p>
          <details className="mt-4 text-xs text-ink-muted">
            <summary className="cursor-pointer">Error details</summary>
            <pre className="panel mt-2 max-h-40 overflow-auto whitespace-pre-wrap p-3">{error.stack ?? error.message}</pre>
          </details>
          <div className="mt-4 flex gap-2">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
          </div>
        </div>
      </div>
    )
  }
}

/** Keeps a crash inside one card so the rest of the page stays usable. */
export class WidgetErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    logger.error('Widget crashed:', error, errorInfo.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="empty" role="alert">
        <p className="empty-title">This widget stopped working</p>
        <p className="empty-text">{this.state.error.message}</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    )
  }
}
