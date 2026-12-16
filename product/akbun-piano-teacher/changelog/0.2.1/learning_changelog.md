# 0.2.1 learning changelog

## How the hands and sound stay together

The player used to schedule each note from the selected tempo alone. A wrist crossing several octaves could still be in flight at the next attack. The player now groups notes into chords after fingering, estimates the palm position for each chord and calculates the available travel time. A fingertip can reach the key during braking on an isolated jump. A quick reversal needs time to brake and change direction.

The clock divides playback into intervals. A leap sets a local speed limit, and overlapping left and right leaps share the lower limit. The player uses this mapping for attacks, releases and clicks. The inverse mapping drives the cursor and key animation from the audio clock. Changing hands, fingering or tempo recalculates the mapping without changing the stored score.
