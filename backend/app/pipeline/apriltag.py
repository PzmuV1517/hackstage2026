"""AprilTag localization (BE3). Emergency fallback for videos without GPS metadata.

Printed tags (family 36h11) hang at known spots; a video that shows one was filmed there.

  python3 backend/app/pipeline/apriltag.py print [dir]   write one printable PNG per tag in TAGS
  python3 backend/app/pipeline/apriltag.py video.mp4     where was this video filmed?
  python3 backend/app/pipeline/apriltag.py               live webcam demo (q quits)
"""
import sys
from collections import Counter

import cv2

# tag id -> (name, lat, lng). Demo positions = the stages/places of backend/app/festival.json (2026 bounds).
TAGS = {
    0: ("Main Stage", 43.961012, 28.638781),
    1: ("Essence Stage", 43.965318, 28.648206),
    2: ("Coca-Cola stand", 43.964912, 28.63984),
    3: ("Food court", 43.964073, 28.644438),
    4: ("VIP deck", 43.96298, 28.636987),
    5: ("Main entrance", 43.966791, 28.636806),
}
SAMPLE_S = 0.5  # look at one frame every half second

_DICT = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_APRILTAG_36h11)
_detector = cv2.aruco.ArucoDetector(_DICT)


def locate_by_apriltag(path) -> tuple[float, float] | None:
    """(lat, lng) of the known tag seen in the most sampled frames, or None."""
    cap = cv2.VideoCapture(str(path))
    step = max(1, round((cap.get(cv2.CAP_PROP_FPS) or 30) * SAMPLE_S))
    seen = Counter()
    i = 0
    while cap.grab():
        if i % step == 0:
            ok, frame = cap.retrieve()
            if ok:
                seen.update(t for t, _ in _detect(frame))
        i += 1
    cap.release()
    if not seen:
        return None
    _, lat, lng = TAGS[seen.most_common(1)[0][0]]
    return lat, lng


def _detect(frame) -> list[tuple[int, object]]:
    """(tag id, corners) of every known tag in the frame."""
    corners, ids, _ = _detector.detectMarkers(frame)
    if ids is None:
        return []
    return [(int(t), c) for t, c in zip(ids.flatten(), corners) if int(t) in TAGS]


def _print_tags(out_dir):
    for tag, (name, _, _) in TAGS.items():
        img = cv2.aruco.generateImageMarker(_DICT, tag, 800)
        # The white margin is part of the tag: without it the detector can't find the border.
        img = cv2.copyMakeBorder(img, 100, 200, 100, 100, cv2.BORDER_CONSTANT, value=255)
        cv2.putText(img, f"#{tag} {name}", (100, 1030), cv2.FONT_HERSHEY_SIMPLEX, 1.5, 0, 3)
        file = f"{out_dir}/tag_{tag}.png"
        if not cv2.imwrite(file, img):
            sys.exit(f"could not write {file}")
        print(file)


def _live():
    cap = cv2.VideoCapture(0)
    while True:
        ok, frame = cap.read()
        if not ok:
            sys.exit("no camera frame (check the camera permission of your terminal)")
        for tag, c in _detect(frame):
            name, lat, lng = TAGS[tag]
            pts = c.astype(int).reshape(-1, 2)
            cv2.polylines(frame, [pts], True, (0, 255, 0), 4)
            cv2.putText(frame, f"{name} ({lat:.5f}, {lng:.5f})", (int(pts[:, 0].min()), int(pts[:, 1].min()) - 12),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 0), 2)
        cv2.imshow("AprilTag demo (q quits)", frame)
        if cv2.waitKey(1) & 0xFF == ord("q"):
            break


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        _live()
    elif args[0] == "print":
        _print_tags(args[1] if len(args) > 1 else ".")
    else:
        found = locate_by_apriltag(args[0])
        name = next((n for n, lat, lng in TAGS.values() if (lat, lng) == found), None)
        print(f"{name} {found}" if found else "no known tag found")
