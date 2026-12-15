// OSMD renders the MusicXML; its cursor is moved to the score tick of the playing note.
// OSMD's own audio player is not used; TimelinePlayer owns timing.

import { OpenSheetMusicDisplay, PointF2D } from 'opensheetmusicdisplay'

// OSMD breaks lines by the width it has in its own units, which is the pixel width divided by the zoom. Holding that
// width fixed keeps the same bars on every line at any window size: a wider window draws the notes bigger, not more of
// them. 1320 px at zoom 1 is also an A4 page at zoom 0.6, three to four bars per line like a printed piano score, so
// the screen and the printout break lines alike.
const SCORE_WIDTH = 1320
const PRINT_ZOOM = 0.6

export class ScoreView {
  private osmd: OpenSheetMusicDisplay
  private ticksPerWhole = 1920
  private musicxml = ''

  private container: HTMLElement
  private resizeFrame = 0

  constructor(container: HTMLElement) {
    this.container = container
    // No part name: OSMD indents the first line to fit "Piano", so the lines below would start further left.
    // The last line is stretched like the others so every barline grid reads the same width.
    this.osmd = new OpenSheetMusicDisplay(container, {
      autoResize: false,
      followCursor: true,
      drawTitle: false,
      cursorsOptions: [{ type: 0, color: getComputedStyle(container).getPropertyValue('--accent').trim(), alpha: 0.35, follow: true }],
      drawPartNames: false,
      drawPartAbbreviations: false,
      stretchLastSystemLine: true,
      backend: 'svg',
    })
    // OSMD's own autoResize would keep the old zoom and reflow the bars, so resizing goes through refresh.
    window.addEventListener('resize', () => {
      cancelAnimationFrame(this.resizeFrame)
      this.resizeFrame = requestAnimationFrame(() => this.refresh())
    })
  }

  private fit(): void {
    const width = this.container.clientWidth
    if (width > 0) this.osmd.Zoom = width / SCORE_WIDTH
  }

  async load(musicxml: string, ticksPerQuarter: number): Promise<void> {
    this.ticksPerWhole = ticksPerQuarter * 4
    this.musicxml = musicxml
    // Photo and MIDI imports are written without <beam>, so OSMD would flag every eighth and 16th on its own. Beam them
    // by beat as printed music does; a file that carries its own beams keeps them.
    this.osmd.setOptions({ autoBeam: !musicxml.includes('<beam') })
    await this.osmd.load(musicxml)
    this.fit()
    this.osmd.render()
    this.osmd.cursor.show()
    this.osmd.cursor.reset()
  }

  // Lays the score out again for the container's current size, keeping the cursor where it was.
  refresh(): void {
    if (!this.container.clientWidth || !this.osmd.IsReadyToRender()) return
    this.fit()
    this.osmd.render()
    this.osmd.cursor.show()
  }

  // Prints the score on A4 pages. The on-screen score is laid out for the window width, so a second OSMD lays it out
  // again as portrait A4 pages, without the cursor, in an off-screen container that only print CSS shows.
  async print(): Promise<void> {
    const host = document.createElement('div')
    host.id = 'print-score'
    document.body.append(host)
    try {
      const osmd = new OpenSheetMusicDisplay(host, {
        autoResize: false,
        drawTitle: true,
        drawPartNames: false,
        drawPartAbbreviations: false,
        autoBeam: !this.musicxml.includes('<beam'),
        pageFormat: 'A4_P',
        pageBackgroundColor: '#FFFFFF',
        backend: 'svg',
      })
      await osmd.load(this.musicxml)
      osmd.Zoom = PRINT_ZOOM
      osmd.render()
      window.print()
    } finally {
      host.remove()
    }
  }

  // Score tick of the note or measure nearest a click (client coordinates), or null outside the music.
  tickAt(clientX: number, clientY: number): number | null {
    const sheet = this.osmd.GraphicSheet
    if (!sheet) return null
    const entry = sheet.GetNearestStaffEntry(sheet.svgToOsmd(sheet.domToSvg(new PointF2D(clientX, clientY))))
    return entry ? entry.getAbsoluteTimestamp().RealValue * this.ticksPerWhole : null
  }

  // Moves the cursor to the last voice entry at or before tick (ticks are the score's own, repeats not unrolled).
  moveTo(tick: number): void {
    const cursor = this.osmd.cursor
    if (!cursor?.Iterator) return
    const target = tick / this.ticksPerWhole + 1e-6
    if (cursor.Iterator.currentTimeStamp.RealValue > target) cursor.reset()
    for (let guard = 0; guard < 10000 && !cursor.Iterator.EndReached; guard++) {
      const clone = cursor.Iterator.clone()
      clone.moveToNext()
      if (clone.EndReached || clone.currentTimeStamp.RealValue > target) break
      cursor.next()
    }
  }
}
