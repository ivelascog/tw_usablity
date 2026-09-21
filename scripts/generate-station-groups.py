import csv
import json
import math
import tempfile
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
WEATHER_FILE = ROOT / "public" / "data" / "Weather.csv"
OUTPUT_FILE = ROOT / "public" / "data" / "station-groups.json"
CSV_OUTPUT_FILE = ROOT / "public" / "data" / "WeatherWithStationGroups.csv"
STATIONS_URL = "https://knmi-ecad-assets-prd.s3.amazonaws.com/download/ECA_blend_station_tg.txt"
COASTLINE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_coastline.geojson"
COASTAL_DISTANCE_KM = 25


def download(url, destination):
    request = urllib.request.Request(url, headers={"User-Agent": "tw-usability-dataset-generator"})
    with urllib.request.urlopen(request) as response, destination.open("wb") as output:
        output.write(response.read())


def dms_to_decimal(value):
    sign = -1 if value.startswith("-") else 1
    degrees, minutes, seconds = value[1:].split(":")
    return sign * (int(degrees) + int(minutes) / 60 + int(seconds) / 3600)


def load_station_coordinates(stations_file):
    lines = stations_file.read_text(encoding="latin-1").splitlines()
    header_index = next(index for index, line in enumerate(lines) if line.startswith("STAID,"))
    coordinates = {}
    for source_row in csv.DictReader(lines[header_index:]):
        row = {key.strip(): value.strip() for key, value in source_row.items()}
        coordinates[int(row["STAID"])] = (
            dms_to_decimal(row["LON"]),
            dms_to_decimal(row["LAT"]),
        )
    return coordinates


def load_coastline_segments(coastline_file):
    geojson = json.loads(coastline_file.read_text(encoding="utf-8"))
    segments = []
    for feature in geojson["features"]:
        geometry = feature["geometry"]
        lines = geometry["coordinates"] if geometry["type"] == "MultiLineString" else [geometry["coordinates"]]
        for line in lines:
            for start, end in zip(line, line[1:]):
                if max(start[0], end[0]) < -20 or min(start[0], end[0]) > 6:
                    continue
                if max(start[1], end[1]) < 25 or min(start[1], end[1]) > 45:
                    continue
                segments.append((start, end))
    return segments


def point_segment_distance_km(point, segment):
    longitude, latitude = point
    (start_lon, start_lat), (end_lon, end_lat) = segment
    longitude_scale = 111.32 * math.cos(math.radians(latitude))
    start_x = (start_lon - longitude) * longitude_scale
    start_y = (start_lat - latitude) * 110.57
    end_x = (end_lon - longitude) * longitude_scale
    end_y = (end_lat - latitude) * 110.57
    delta_x, delta_y = end_x - start_x, end_y - start_y
    length_squared = delta_x * delta_x + delta_y * delta_y
    if length_squared == 0:
        return math.hypot(start_x, start_y)
    position = max(0, min(1, -(start_x * delta_x + start_y * delta_y) / length_squared))
    return math.hypot(start_x + position * delta_x, start_y + position * delta_y)


def distance_to_coast_km(point, segments):
    longitude, latitude = point
    nearby_segments = (
        segment for segment in segments
        if min(segment[0][0], segment[1][0]) <= longitude + 0.5
        and max(segment[0][0], segment[1][0]) >= longitude - 0.5
        and min(segment[0][1], segment[1][1]) <= latitude + 0.5
        and max(segment[0][1], segment[1][1]) >= latitude - 0.5
    )
    return min(
        (point_segment_distance_km(point, segment) for segment in nearby_segments),
        default=math.inf,
    )


def generate_dataset(stations_file, coastline_file):
    with WEATHER_FILE.open(encoding="utf-8", newline="") as weather_file:
        station_ids = sorted({int(row["STAID"]) for row in csv.DictReader(weather_file)})

    coordinates = load_station_coordinates(stations_file)
    missing_coordinates = [station_id for station_id in station_ids if station_id not in coordinates]
    if missing_coordinates:
        raise RuntimeError(f"Missing ECA&D coordinates for station IDs: {missing_coordinates}")

    coastline_segments = load_coastline_segments(coastline_file)
    groups = {}
    for station_id in station_ids:
        distance = distance_to_coast_km(coordinates[station_id], coastline_segments)
        groups[str(station_id)] = (
            "Coastal Stations" if distance <= COASTAL_DISTANCE_KM else "Interior Stations"
        )

    result = {
        "metadata": {
            "coastalDistanceKm": COASTAL_DISTANCE_KM,
            "stationSource": STATIONS_URL,
            "coastlineSource": COASTLINE_URL,
        },
        "groups": groups,
    }
    OUTPUT_FILE.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")

    with (
        WEATHER_FILE.open(encoding="utf-8", newline="") as source_file,
        CSV_OUTPUT_FILE.open("w", encoding="utf-8", newline="") as destination_file,
    ):
        reader = csv.DictReader(source_file)
        fieldnames = [*reader.fieldnames, "StationGroup"]
        writer = csv.DictWriter(destination_file, fieldnames=fieldnames)
        writer.writeheader()
        for row in reader:
            row["StationGroup"] = groups[row["STAID"]]
            writer.writerow(row)

    totals = {group: list(groups.values()).count(group) for group in sorted(set(groups.values()))}
    print(
        f"Generated {OUTPUT_FILE.relative_to(ROOT)} and {CSV_OUTPUT_FILE.relative_to(ROOT)} "
        f"for {len(groups)} stations: {totals}"
    )


def main():
    with tempfile.TemporaryDirectory(prefix="tw-station-groups-") as temporary_directory:
        temporary_path = Path(temporary_directory)
        stations_file = temporary_path / "ECA_blend_station_tg.txt"
        coastline_file = temporary_path / "ne_10m_coastline.geojson"
        download(STATIONS_URL, stations_file)
        download(COASTLINE_URL, coastline_file)
        generate_dataset(stations_file, coastline_file)


if __name__ == "__main__":
    main()
