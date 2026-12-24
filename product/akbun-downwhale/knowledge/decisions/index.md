# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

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
* [The whale is the hood, and nothing sticks out below the head](2026-12-whale-on-the-head.md) - The fluke rises behind the head, where the camera sees its breadth, and the trunk stays round.
