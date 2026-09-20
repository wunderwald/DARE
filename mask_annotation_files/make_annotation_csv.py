"""Turn a Solomon Coder annotation file into per-frame and per-run CSVs aligned to a mask file.

    python make_annotation_csv.py 1I7A2262.csv --masks 1I7A2262.h5 --out-dir out/
    python make_annotation_csv.py 1I7A2262.csv --fps 25 --out-dir out/        # no mask file

Writes two files named after the annotation file:

  <session>_frames.csv      one row per mask row (= per video frame at 25 fps)
      frame_idx, time_s, behaviour, calling, unusable, unclear, calibration, comment,
      and with --masks: mask_state, n_traj, box_x0, box_y0, box_x1, box_y1 (video pixels,
      x1/y1 exclusive, empty when the frame has no mask)
  <session>_behaviours.csv  the same labels run-length compressed: one row per stretch of
      frames with the same (behaviour, calling, unusable, unclear)
      behaviour, calling, unusable, unclear, start_s, end_s, duration_s, start_frame, end_frame,
      n_frames  (end_frame inclusive; end_s = start of the next run)

Alignment: the annotation file has one row per 0.2 s of video, time from video start. Frame at
time t takes the annotation row at floor(t / 0.2), i.e. a label at 12.4 s is taken to hold for
[12.4, 12.6). Frames past the last annotation row (video tail) get empty labels and
``beyond_annotation`` = 1 in the per-frame file.

Standalone: stdlib only; ``--masks`` needs numpy + h5py (eagle_masks.py beside this file).
"""
from __future__ import annotations

import argparse
import csv
import math
import sys
from pathlib import Path

STEP = 0.2                        # annotation resolution, seconds
UNUSABLE = "Handled/ Unnatural Behaviour"
UNCLEAR = "Unclear Behaviour"
RUN_KEY = ("behaviour", "calling", "unusable", "unclear")


def read_annotations(path: Path) -> tuple[dict[str, str], list[dict[str, str]]]:
    """Meta-data block as a dict, then one dict per 0.2 s row with the original column names."""
    with open(path, newline="", encoding="utf-8-sig", errors="replace") as fh:
        rows = list(csv.reader(fh))
    start = next((i for i, r in enumerate(rows) if r and r[0].strip() == "Time"), None)
    if start is None:
        sys.exit(f"{path}: no 'Time' header row")
    header = {}
    for r in rows[:start]:
        if r and r[0].strip() and r[0].strip() != "Meta Data" and len(r) > 1 and r[1].strip():
            header[r[0].strip()] = r[1].strip()
    cols = [c.strip() for c in rows[start]]
    table = [dict(zip(cols, [v.strip() for v in r])) for r in rows[start + 1:] if r and r[0].strip()]
    return header, table


def label_of(row: dict[str, str] | None) -> dict[str, str]:
    if row is None:
        return {"behaviour": "", "calling": "", "unusable": "", "unclear": "", "calibration": "", "comment": ""}
    return {"behaviour": row.get("Main Behaviour", ""),
            "calling": row.get("Calling Behaviour", ""),
            "unusable": "1" if row.get("Unusable", "") == UNUSABLE else "",
            "unclear": "1" if row.get("Clarity", "") == UNCLEAR else "",
            "calibration": row.get("Calibration", ""),
            "comment": row.get("Comments", "")}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("annotation", type=Path)
    ap.add_argument("--masks", type=Path, default=None, help="<session>.h5; adds mask columns and fixes fps/N")
    ap.add_argument("--fps", type=float, default=25.0, help="frame rate of the frame table without --masks")
    ap.add_argument("--video-size", default=None, metavar="WxH",
                    help="video frame size if the mask file does not record it, e.g. 1920x1080")
    ap.add_argument("--out-dir", type=Path, default=Path("."))
    a = ap.parse_args()

    header, table = read_annotations(a.annotation)
    session = a.annotation.stem
    t_ann = [float(r["Time"]) for r in table]
    steps = {round(b - x, 3) for x, b in zip(t_ann, t_ann[1:])}
    if steps - {STEP}:
        print(f"warning: annotation time steps other than {STEP}s: {sorted(steps)[:5]}", file=sys.stderr)

    mf = None
    if a.masks:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from eagle_masks import MaskFile
        vs = tuple(int(v) for v in a.video_size.lower().split("x")) if a.video_size else None
        mf = MaskFile(a.masks, video_size=vs)
        fps, n = mf.fps, mf.n_frames
        states, ntraj = mf.states(), mf.n_traj()
        try:
            boxes = mf.boxes(full_res=True); box_note = "video pixels"
        except ValueError:
            boxes = mf.boxes(full_res=False); box_note = f"MASK pixels ({mf.width}x{mf.height}); video size unknown"
        print(f"masks: {n} rows at {fps:g}/s; boxes in {box_note}")
    else:
        fps = a.fps
        n = int(math.ceil((t_ann[-1] + STEP) * fps))

    frames = []
    for i in range(n):
        t = i / fps
        k = int(math.floor(t / STEP + 1e-6))
        beyond = k >= len(table)
        rec = {"frame_idx": i, "time_s": f"{t:.3f}", **label_of(None if beyond else table[k]),
               "beyond_annotation": "1" if beyond else ""}
        if mf is not None:
            b = boxes[i]
            rec.update({"mask_state": states[i], "n_traj": int(ntraj[i]),
                        "box_x0": "" if b[0] < 0 else int(b[0]), "box_y0": "" if b[0] < 0 else int(b[1]),
                        "box_x1": "" if b[0] < 0 else int(b[2]), "box_y1": "" if b[0] < 0 else int(b[3])})
        frames.append(rec)

    runs = []
    for rec in frames:
        key = tuple(rec[c] for c in RUN_KEY)
        if runs and runs[-1]["key"] == key:
            runs[-1]["end_frame"] = rec["frame_idx"]
        else:
            runs.append({"key": key, "start_frame": rec["frame_idx"], "end_frame": rec["frame_idx"]})
    run_rows = []
    for r in runs:
        s, e = r["start_frame"], r["end_frame"]
        run_rows.append({**dict(zip(RUN_KEY, r["key"])),
                         "start_s": f"{s / fps:.3f}", "end_s": f"{(e + 1) / fps:.3f}",
                         "duration_s": f"{(e + 1 - s) / fps:.3f}",
                         "start_frame": s, "end_frame": e, "n_frames": e + 1 - s})

    a.out_dir.mkdir(parents=True, exist_ok=True)
    fp = a.out_dir / f"{session}_frames.csv"
    with open(fp, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(frames[0])); w.writeheader(); w.writerows(frames)
    bp = a.out_dir / f"{session}_behaviours.csv"
    with open(bp, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(run_rows[0])); w.writeheader(); w.writerows(run_rows)

    n_beyond = sum(1 for r in frames if r["beyond_annotation"])
    labelled = sum(1 for r in frames if r["behaviour"])
    print(f"{session} ({header.get('Bird_id', '?')}): {len(table)} annotation rows, {t_ann[-1]:.1f} s; "
          f"{n} frames at {fps:g} fps, {labelled} with a behaviour, {n_beyond} past the annotations")
    print(f"  {fp}\n  {bp}  ({len(run_rows)} runs)")
    if mf is not None:
        mf.close()


if __name__ == "__main__":
    main()
