# Eagle mask and annotation files

For each falconry video session `<session>` (e.g. `1I7A2262`) there are three files:

| file | what |
|---|---|
| `<session>.h5` | one bird mask per video frame, from an automatic segmentation pipeline |
| `<session>_frames.csv` | the human behaviour annotation per video frame, plus the mask state and bounding box |
| `<session>_behaviours.csv` | the same annotation compressed to runs: one row per stretch of one behaviour, with start and stop times |

Two scripts are included. `eagle_masks.py` reads the mask file (needs `numpy` and `h5py`;
`opencv-python` only for the overlay check). `make_annotation_csv.py` is what produced the CSVs
from the original Solomon Coder annotation file and is here for reference.

## Quick start

```bash
pip install numpy h5py
python eagle_masks.py 1I7A2262.h5                 # what is in the file
python eagle_masks.py 1I7A2262.h5 --overlay 1I7A2262.mov --out check.mp4 --start 60 --end 70
```

```python
from eagle_masks import MaskFile

with MaskFile("1I7A2262.h5") as mf:
    i = mf.frame_at(40.0)                     # mask row for video time 40 s
    mask = mf.mask(i, full_res=True)          # bool array, video frame size (1080 x 1920)
    box = mf.boxes(full_res=True)[i]          # x0, y0, x1, y1 in video pixels, -1 if no mask
    state = mf.states()[i]                    # "confident", "absent", ...
    block = mf.masks(1000, 1100, full_res=True)   # 100 consecutive frames at once
```

## The mask file

Row `i` of the file is video time `i / sample_fps` seconds. `sample_fps` is 25 for every file.
The 1I7A videos are 25 fps, so row `i` is video frame `i`. The NJAFLM videos are 50 fps, so row
`i` is video frame `2i`; use time, not frame number, to line them up.

Masks are stored at 960 x 540, half the video resolution, bit-packed and gzip-compressed. The
reader unpacks and, with `full_res=True`, upsamples them to the video size by nearest neighbour.
Boxes are stored in mask pixels and scaled to video pixels the same way. Some early files do not
record the video size; open those as `MaskFile(path, video_size=(1920, 1080))` (all the falconry
videos are 1920 x 1080), or pass `--video-size 1920x1080` on the command line.

Each row has a `state` saying how the mask was arrived at. The pipeline tracks the bird with
several overlapping tracker runs per frame and takes a majority vote:

| state | meaning | mask stored |
|---|---|---|
| `confident` | two or more tracker runs covered the frame and agreed on the shape | yes |
| `single_traj` | only one run covered the frame; no vote was possible | yes, unchecked |
| `weak` | several runs, low agreement on shape; the majority vote is stored | yes |
| `contested` | runs disagreed on whether the bird is visible at all | no |
| `unresolved` | runs saw the bird but agreed on no shape | no |
| `absent` | every run reports the bird out of frame | no |
| `uncovered` | no run reached this frame | no |

Rows without a mask hold an all-zero mask and a box of -1. On the two sessions checked so far
about 97% of frames are `confident`. There is no manual ground truth yet: these are the
pipeline's outputs, and `confident` means the tracker runs agreed with each other, not that a
person has checked them.

Datasets in the file, for reading it without the helper: `mask_packed` uint8 (N, 540, 120),
unpack with `np.unpackbits(x, axis=-1, count=960)`; `time_s`, `state` (codes in
`attrs["state_codes"]`), `box`, `n_traj`, `presence_agreement`, `agreement_median`.

## The annotation CSVs

The source is a Solomon Coder file with one row per 0.2 s of video. A label at time `t` is taken
to hold for `[t, t + 0.2)`; whether the annotator's convention was forward or backward in time
is not documented, so labels may be offset by up to one annotation step (0.2 s, 5 frames).

`<session>_frames.csv`, one row per mask row:

| column | |
|---|---|
| `frame_idx`, `time_s` | mask row and video time |
| `behaviour` | the ethogram label ("Circling", "Standing", "Gulping", ...); empty when none was scored |
| `calling` | "Calling" when the bird was vocalising, else empty |
| `unusable` | 1 while the bird was being handled or behaving unnaturally (the annotators' "Unusable" flag) |
| `unclear` | 1 where the annotator marked the behaviour as unclear |
| `calibration` | `Initial_Start` / `Initial_End` marks bracketing the sync shake at the start and end of a session |
| `comment` | annotator free text |
| `beyond_annotation` | 1 for video frames after the last annotation row |
| `mask_state`, `n_traj` | from the mask file (see above) |
| `box_x0`, `box_y0`, `box_x1`, `box_y1` | mask bounding box in video pixels, `x1`/`y1` exclusive; empty when no mask |

`<session>_behaviours.csv`, one row per run of consecutive frames with the same
`behaviour`, `calling`, `unusable` and `unclear`: `start_s`, `end_s` (start of the next run),
`duration_s`, `start_frame`, `end_frame` (inclusive), `n_frames`. Runs with an empty behaviour
are kept so the rows tile the whole video.

To regenerate the CSVs from an annotation file:

```bash
python make_annotation_csv.py 1I7A2262.csv --masks 1I7A2262.h5 --out-dir .
```
