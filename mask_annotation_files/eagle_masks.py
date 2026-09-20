"""Read a DARE eagle mask file (``<session>.h5``): one bird mask per video frame.

Standalone: needs only ``numpy`` and ``h5py``. ``opencv-python`` is needed only for ``--overlay``.

    python eagle_masks.py 1I7A2262.h5                       # print what is in the file
    python eagle_masks.py 1I7A2262.h5 --overlay 1I7A2262.mov --out check.mp4 --start 60 --end 70

    from eagle_masks import MaskFile
    with MaskFile("1I7A2262.h5") as mf:
        m = mf.mask(1000, full_res=True)     # bool array, same size as the video frame
        i = mf.frame_at(40.0)                # mask row for video time 40 s
        print(mf.states()[i], mf.boxes(full_res=True)[i])

File layout (N mask rows; masks are H x W, smaller than the video, see ``scale``):

    mask_packed   uint8  (N, H, W/8)  bit-packed masks, np.packbits along the last axis
    time_s        float  (N,)         video time of each row, seconds
    state         uint8  (N,)         consensus state, codes in attrs["state_codes"]
    box           int16  (N, 4)       x0, y0, x1, y1 (exclusive) of the mask in mask pixels, -1 if none
    n_traj        uint8  (N,)         how many SAM 2 trajectories covered the frame
    presence_agreement, agreement_median  float (N,)  vote statistics, NaN where not defined

attrs: sample_fps (rows per second of video), width, height (mask size), source_width,
source_height (video size), scale (= source_width / width), source_video, state_codes, created.

Row i is at video time i / sample_fps. For a 25 fps video with sample_fps 25, row i is video
frame i. For the 50 fps NJAFLM videos (sample_fps 25), row i is video frame 2i.

States, from best to worst:
    confident    two or more trajectories covered the frame and agreed on the shape
    single_traj  one trajectory only, no vote possible; mask present but unchecked
    weak         several trajectories, low shape agreement; mask is the majority vote
    contested    trajectories disagreed about whether the bird is visible; NO mask stored
    unresolved   trajectories saw the bird but agreed on no shape; NO mask
    absent       every trajectory reports the bird out of frame; NO mask
    uncovered    no trajectory reached the frame; NO mask
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import h5py
import numpy as np

STATES = ["uncovered", "absent", "unresolved", "contested", "weak", "single_traj", "confident"]
HAS_MASK = {"confident", "single_traj", "weak"}


def upscale(mask: np.ndarray, width: int, height: int) -> np.ndarray:
    """Nearest-neighbour resize of a (h, w) or (n, h, w) bool mask to (height, width)."""
    h, w = mask.shape[-2:]
    ys = (np.arange(height) * h // height)
    xs = (np.arange(width) * w // width)
    return mask[..., ys[:, None], xs[None, :]]


class MaskFile:
    def __init__(self, path: str | Path, video_size: tuple[int, int] | None = None):
        """``video_size`` = (width, height) of the video; only needed when the file does not
        record it (some early files), for ``full_res=True``. The falconry videos are 1920 x 1080."""
        self.path = Path(path)
        self.f = h5py.File(self.path, "r")
        a = self.f.attrs
        self.fps = float(a["sample_fps"])
        self.width, self.height = int(a["width"]), int(a["height"])
        self.n_frames = int(self.f["mask_packed"].shape[0])
        self.source_width = int(a["source_width"]) if "source_width" in a else None
        self.source_height = int(a["source_height"]) if "source_height" in a else None
        if video_size is not None:
            self.source_width, self.source_height = int(video_size[0]), int(video_size[1])
        self.scale = self.source_width / self.width if self.source_width else None
        codes = json.loads(a["state_codes"]) if "state_codes" in a else {s: i for i, s in enumerate(STATES)}
        self._code_to_state = {int(v): k for k, v in codes.items()}

    # -- housekeeping ---------------------------------------------------------------------------
    def close(self) -> None:
        self.f.close()

    def __enter__(self) -> "MaskFile":
        return self

    def __exit__(self, *exc) -> None:
        self.close()

    def _target_size(self, full_res: bool) -> tuple[int, int]:
        if not full_res:
            return self.width, self.height
        if self.source_width is None:
            raise ValueError("file does not record the video size; open it as "
                             "MaskFile(path, video_size=(1920, 1080))")
        return self.source_width, self.source_height

    # -- time <-> row ---------------------------------------------------------------------------
    def time_of(self, i: int) -> float:
        return float(self.f["time_s"][i])

    def frame_at(self, t: float) -> int:
        """Mask row for video time ``t`` (seconds)."""
        return int(min(max(round(t * self.fps), 0), self.n_frames - 1))

    # -- masks ----------------------------------------------------------------------------------
    def masks(self, lo: int = 0, hi: int | None = None, full_res: bool = False) -> np.ndarray:
        """Bool masks for rows [lo, hi) -> (hi - lo, H, W). Rows without a mask are all False."""
        packed = self.f["mask_packed"][lo:hi]
        m = np.unpackbits(packed, axis=-1, count=self.width).astype(bool)
        w, h = self._target_size(full_res)
        return m if (w, h) == (self.width, self.height) else upscale(m, w, h)

    def mask(self, i: int, full_res: bool = False) -> np.ndarray:
        return self.masks(i, i + 1, full_res)[0]

    # -- per-row metadata -----------------------------------------------------------------------
    def states(self) -> np.ndarray:
        """State name per row, as a string array."""
        codes = self.f["state"][:]
        return np.array([self._code_to_state.get(int(c), "?") for c in codes])

    def has_mask(self) -> np.ndarray:
        return np.isin(self.states(), list(HAS_MASK))

    def times(self) -> np.ndarray:
        return self.f["time_s"][:]

    def n_traj(self) -> np.ndarray:
        return self.f["n_traj"][:]

    def boxes(self, full_res: bool = False) -> np.ndarray:
        """(N, 4) int array of x0, y0, x1, y1 (x1/y1 exclusive); -1 where there is no mask."""
        b = self.f["box"][:].astype(np.int64)
        if full_res:
            w, h = self._target_size(True)
            sx, sy = w / self.width, h / self.height
            has = b[:, 0] >= 0
            b[has, 0] = np.floor(b[has, 0] * sx); b[has, 2] = np.ceil(b[has, 2] * sx)
            b[has, 1] = np.floor(b[has, 1] * sy); b[has, 3] = np.ceil(b[has, 3] * sy)
        return b

    def summary(self) -> dict[str, int]:
        s = self.states()
        return {name: int((s == name).sum()) for name in STATES if (s == name).any()}

    def describe(self) -> str:
        a = self.f.attrs
        lines = [f"{self.path.name}: {self.n_frames} rows at {self.fps:g} rows/s "
                 f"({self.n_frames / self.fps:.1f} s of video)",
                 f"  mask size {self.width}x{self.height}"
                 + (f", video {self.source_width}x{self.source_height} (scale {self.scale:g})"
                    if self.source_width else ", video size not recorded"),
                 f"  source video: {a.get('source_video', '?')}",
                 f"  created: {a.get('created', '?')}",
                 "  states: " + ", ".join(f"{k} {v}" for k, v in self.summary().items()),
                 f"  rows with a mask: {int(self.has_mask().sum())}"]
        return "\n".join(lines)


def overlay(mask_path: Path, video: Path, out: Path, start_s: float = 0.0,
            end_s: float | None = None, alpha: float = 0.45) -> None:
    """Write a clip of the video with the mask tinted red and its box drawn. Needs opencv."""
    import cv2
    with MaskFile(mask_path) as mf:
        cap = cv2.VideoCapture(str(video))
        if not cap.isOpened():
            sys.exit(f"cannot open {video}")
        vfps = cap.get(cv2.CAP_PROP_FPS)
        vw, vh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        n_video = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        f0 = int(round(start_s * vfps))
        f1 = n_video if end_s is None else min(n_video, int(round(end_s * vfps)))
        cap.set(cv2.CAP_PROP_POS_FRAMES, f0)
        wr = cv2.VideoWriter(str(out), cv2.VideoWriter_fourcc(*"mp4v"), vfps, (vw, vh))
        states = mf.states()
        for vf in range(f0, f1):
            ok, frame = cap.read()
            if not ok:
                break
            i = mf.frame_at(vf / vfps)                       # nearest mask row by time
            m = upscale(mf.mask(i), vw, vh)
            if m.any():
                tint = frame.copy(); tint[m] = (0, 0, 255)
                frame = cv2.addWeighted(frame, 1 - alpha, tint, alpha, 0)
                ys, xs = np.nonzero(m)
                cv2.rectangle(frame, (xs.min(), ys.min()), (xs.max(), ys.max()), (0, 255, 255), 2)
            cv2.putText(frame, f"{vf / vfps:8.2f}s  row {i}  {states[i]}", (10, 30),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.9, (255, 255, 255), 2, cv2.LINE_AA)
            wr.write(frame)
        wr.release(); cap.release()
    print(f"wrote {out}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("mask_file", type=Path)
    ap.add_argument("--overlay", type=Path, metavar="VIDEO", help="render a check clip from this video")
    ap.add_argument("--out", type=Path, default=Path("overlay.mp4"))
    ap.add_argument("--start", type=float, default=0.0, help="clip start, seconds")
    ap.add_argument("--end", type=float, default=None, help="clip end, seconds (default: to the end)")
    ap.add_argument("--video-size", default=None, metavar="WxH",
                    help="video frame size if the file does not record it, e.g. 1920x1080")
    a = ap.parse_args()
    vs = tuple(int(v) for v in a.video_size.lower().split("x")) if a.video_size else None
    with MaskFile(a.mask_file, video_size=vs) as mf:
        print(mf.describe())
    if a.overlay:
        overlay(a.mask_file, a.overlay, a.out, a.start, a.end)


if __name__ == "__main__":
    main()
