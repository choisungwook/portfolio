# Decisions

## 목록

* [Everything is computed in the page, with no library or asset](2026-12-no-dependency.md) - WebGL2 and Web Audio are used directly, and shapes, textures and music are generated.
* [The body is read from a silhouette, not from a pose model](2026-12-stance-from-silhouette.md) - The empty room is remembered and the outline that differs from it gives lean, crouch and raised arms.
* [The time of day depends on the place, not on the clock](2026-12-light-follows-place.md) - Sun, sky, haze and exposure are interpolated along the way down.
* [The sky is drawn at half size and mountain shadows are kept in a map](2026-12-small-sky-and-map-shadow.md) - Two costs that every pixel paid were moved out of the main pass.
* [Deploy as static files on Cloudflare](2026-12-static-files-on-cloudflare.md) - The source folder is uploaded as it is, with no build and no server code.
* [A page that failed on a phone never fails the same way twice](2026-12-survive-on-phones.md) - Loading makes little garbage, a lost picture is rebuilt in place, and the next page after a failure starts lighter.
* [The camera moves in angles about the rider, and only a closed curtain may cut](2026-12-camera-walks-round.md) - Views blend by letting their difference die away, so that no transition is written by hand.
* [The rider moves by a sheet of poses in numbers](2026-12-pose-sheet.md) - Ten rows are mixed by what the ride is doing, with no recorded motion and nothing to download.
* [A ride takes a minute and a half, with two places to slow down](2026-12-ninety-seconds.md) - The course was cut to 1510 m, not made faster.
* [A jump must be seen, not only happen](2026-12-a-jump-is-seen.md) - The view stays below, the ramps are marked and the hint comes back.
* [Sound is woken after every absence, whatever the browser says of it](2026-12-sound-is-not-believed.md) - Off and on again when the page is seen, once more at the first touch, and a new context if that fails.
* [One text at a time, and none for much of the ride](2026-12-one-text-at-a-time.md) - The story, lessons and trick names take turns, a test counts them, and places are named under the map.
* [A storyteller says a dozen lines, recorded ahead](2026-12-a-storyteller.md) - Lines tied to places and deeds, dropped when late, made by a speech model without anybody's voice.
* [The whale is the hood, and nothing sticks out below the head](2026-12-whale-on-the-head.md) - The fluke rises behind the head, where the camera sees its breadth, and the trunk stays round.
