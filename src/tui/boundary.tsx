import { Component, type ReactNode } from "react"
import { Empty } from "./kit/screen.tsx"

interface BoundaryProps {
  onError: (error: unknown) => void
  children: ReactNode
}

/** Shows a message in place of a screen that crashed, so that the rest of the app stays usable. */
export class Boundary extends Component<BoundaryProps, { message: string | null }> {
  override state = { message: null }

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) }
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(error)
  }

  override render(): ReactNode {
    if (this.state.message === null) return this.props.children
    return (
      <Empty
        title="This screen ran into a problem"
        text={this.state.message}
        keys={[
          ["esc", "go back"],
          ["g i", "inbox"],
        ]}
      />
    )
  }
}
