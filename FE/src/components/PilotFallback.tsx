import { Component } from 'react';
import type { ReactNode } from 'react';

/** A page on trial that fails, or whose file cannot be loaded, must not take the usual one away. */
export default class PilotFallback extends Component<{ /** For the console. */ page: string; children: ReactNode; instead: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(`[ArchTime] the new ${this.props.page} failed; the usual one is shown`, error); }
  render() { return this.state.failed ? this.props.instead : this.props.children; }
}
