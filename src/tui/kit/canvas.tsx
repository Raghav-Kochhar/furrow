// A free drawing area for charts and timelines.

import {
  Renderable,
  TextAttributes,
  type MouseEvent,
  type OptimizedBuffer,
  type RenderableOptions,
  type RenderContext,
} from "@opentui/core"
import { extend } from "@opentui/react"
import { cutText, rgba } from "./line.tsx"

/** Draws in cells, from (0, 0) at the top left of the canvas. Anything outside the canvas is cut off. */
export class Painter {
  constructor(
    private readonly buffer: OptimizedBuffer,
    private readonly left: number,
    private readonly top: number,
    readonly width: number,
    readonly height: number,
  ) {}

  text(x: number, y: number, text: string, fg: string, options: { bg?: string; bold?: boolean } = {}): void {
    if (y < 0 || y >= this.height || x < 0 || x >= this.width) return
    const cut = cutText(text, this.width - x)
    const bg = options.bg ? rgba(options.bg) : undefined
    this.buffer.drawText(cut, this.left + x, this.top + y, rgba(fg), bg, options.bold ? TextAttributes.BOLD : 0)
  }

  fill(x: number, y: number, width: number, height: number, color: string): void {
    const [x0, y0] = [Math.max(0, x), Math.max(0, y)]
    const [x1, y1] = [Math.min(this.width, x + width), Math.min(this.height, y + height)]
    if (x1 > x0 && y1 > y0) this.buffer.fillRect(this.left + x0, this.top + y0, x1 - x0, y1 - y0, rgba(color))
  }
}

export type Draw = (painter: Painter) => void

interface CanvasOptions extends RenderableOptions<CanvasRenderable> {
  draw?: Draw
}

class CanvasRenderable extends Renderable {
  private paint: Draw | undefined

  constructor(ctx: RenderContext, options: CanvasOptions) {
    super(ctx, options)
    this.paint = options.draw
  }

  set draw(draw: Draw | undefined) {
    this.paint = draw
    this.requestRender()
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    this.paint?.(new Painter(buffer, this.screenX, this.screenY, this.width, this.height))
  }
}

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "cell-canvas": typeof CanvasRenderable
  }
}

extend({ "cell-canvas": CanvasRenderable })

interface CanvasProps {
  width: number
  height: number
  draw: Draw
  onMouseDown?: (event: MouseEvent) => void
  onMouseDrag?: (event: MouseEvent) => void
  onMouseDragEnd?: () => void
}

/** An area that `draw` paints. It paints again whenever the component draws. */
export function Canvas(props: CanvasProps) {
  return <cell-canvas {...props} />
}
