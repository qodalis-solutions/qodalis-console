import { Component, type ReactNode } from 'react';

/** A panel (`name`, the CLI's when absent) that fails leaves the page as it was (the panel is an extra: it needs no fallback of its own), and so does one whose code does not load. */
export default class CliPanelBoundary extends Component<{ children: ReactNode; name?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(`The ${this.props.name ?? 'CLI'} panel failed`, error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

