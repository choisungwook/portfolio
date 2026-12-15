# 0.2.0 learning changelog

## One coordinate system

The 2D keyboard used to rebuild a pitch map for every black key, and the 3D piano positioned keys separately. Both now use the same 52 white-key intervals. A black key sits on the boundary between its neighbors. Fitting the whole song once keeps the view still when the player switches hands or jumps between measures.

## Timing and legibility

A minimum bar height used to push the leading edge of a short note past its onset. The waterfall now clips both ends to the visible time window and leaves out the number when it cannot fit. The key itself still shows the finger.

In 3D, a number painted directly on the white key could disappear behind the neighboring black keys. A camera-facing disc above each active key keeps the digit visible. Black and white keys place the discs at different depths so adjacent notes remain distinct.
