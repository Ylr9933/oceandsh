"""Ocean basin presets, data source catalog, and CF standard_name dictionary."""

from __future__ import annotations

from typing import Any


BASIN_PRESETS: dict[str, dict[str, Any]] = {
    "south_china_sea": {
        "id": "south_china_sea",
        "name": "South China Sea",
        "bbox": [105.0, 3.0, 122.0, 24.0],
        "center": [113.5, 13.5],
        "description": "Marginal sea governed by East Asian monsoon, Kuroshio intrusion, and spring warm pool.",
    },
    "kuroshio": {
        "id": "kuroshio",
        "name": "Kuroshio Extension",
        "bbox": [125.0, 22.0, 155.0, 40.0],
        "center": [140.0, 31.0],
        "description": "Western boundary current and high eddy-kinetic-energy frontal jet.",
    },
    "nino34": {
        "id": "nino34",
        "name": "Nino 3.4 Region",
        "bbox": [-170.0, -5.0, -120.0, 5.0],
        "center": [-145.0, 0.0],
        "description": "Canonical equatorial Pacific ENSO monitoring box (5S-5N, 170W-120W).",
    },
    "bay_of_bengal": {
        "id": "bay_of_bengal",
        "name": "Bay of Bengal",
        "bbox": [80.0, 5.0, 96.0, 22.0],
        "center": [88.0, 13.5],
        "description": "Strong freshwater stratification and pronounced barrier layer basin.",
    },
    "north_atlantic": {
        "id": "north_atlantic",
        "name": "North Atlantic Subpolar",
        "bbox": [-65.0, 35.0, -10.0, 65.0],
        "center": [-37.5, 50.0],
        "description": "Gulf Stream extension, AMOC convection, and deep mixed layers.",
    },
    "southern_ocean": {
        "id": "southern_ocean",
        "name": "Southern Ocean (Drake-Kerguelen)",
        "bbox": [-70.0, -68.0, 80.0, -40.0],
        "center": [5.0, -54.0],
        "description": "Antarctic Circumpolar Current fronts and deep water ventilation.",
    },
    "arctic": {
        "id": "arctic",
        "name": "Arctic Basin",
        "bbox": [-180.0, 66.0, 180.0, 88.0],
        "center": [0.0, 77.0],
        "description": "Sea-ice marginal zone, halocline stratification, and Atlantification.",
    },
    "global": {
        "id": "global",
        "name": "Global Ocean",
        "bbox": [-180.0, -80.0, 180.0, 80.0],
        "center": [0.0, 0.0],
        "description": "Full global ocean coverage (use coarse grids or brief windows to control size).",
    },
}


DATA_SOURCES: list[dict[str, Any]] = [
    {
        "id": "noaa_oisst_v21",
        "name": "NOAA OISST v2.1 (AVHRR Daily 0.25 deg)",
        "access": "direct_erddap",
        "auth_required": False,
        "endpoint": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180",
        "variables": ["sst", "anom", "err", "ice"],
        "cadence": "daily",
        "resolution": "0.25 deg",
        "notes": "Server-side spatio-temporal subsetting via ERDDAP griddap. Nearest grid cell is returned.",
    },
    {
        "id": "noaa_ersst_v5",
        "name": "NOAA ERSST v5 (Monthly 2.0 deg)",
        "access": "direct_erddap",
        "auth_required": False,
        "endpoint": "https://coastwatch.pfeg.noaa.gov/erddap/griddap/nceiErsst5",
        "variables": ["sst", "ssta"],
        "cadence": "monthly",
        "resolution": "2.0 deg",
        "notes": "Long-record (1854-present) monthly SST and anomaly suitable for 30+ year climate baselines.",
    },
    {
        "id": "argo_gdac",
        "name": "Argo GDAC Core & BGC Profiles",
        "access": "direct_http",
        "auth_required": False,
        "endpoint": "https://data-argo.ifremer.fr/dac",
        "fallback_endpoint": "https://usgodae.org/pub/outgoing/argo/dac",
        "variables": ["TEMP_ADJUSTED", "PSAL_ADJUSTED", "PRES_ADJUSTED", "DOXY_ADJUSTED"],
        "cadence": "~10-day cycle",
        "resolution": "point profile",
        "notes": "Retrieves official NetCDF profile by DAC, WMO ID, cycle, and mode (D/R/A). Check Argo QC flags.",
    },
    {
        "id": "erddap_catalog",
        "name": "NOAA CoastWatch ERDDAP Live Catalog",
        "access": "direct_search",
        "auth_required": False,
        "endpoint": "https://coastwatch.pfeg.noaa.gov/erddap/search/index.json",
        "variables": ["chlorophyll", "currents", "ssh", "wind", "salinity"],
        "cadence": "varies",
        "resolution": "varies",
        "notes": "Live metadata search for gridded satellite & reanalysis datasets.",
    },
    {
        "id": "copernicus_cmems",
        "name": "Copernicus Marine Service (CMEMS)",
        "access": "external_authenticated",
        "auth_required": True,
        "endpoint": "https://data.marine.copernicus.eu/",
        "variables": ["thetao", "so", "zos", "uo", "vo", "chl", "o2"],
        "cadence": "hourly/daily/monthly",
        "resolution": "1/12 deg global & regional",
        "notes": "Requires Copernicus Marine account and copernicusmarine CLI credentials configured locally.",
    },
    {
        "id": "gebco_bathymetry",
        "name": "GEBCO Gridded Bathymetry",
        "access": "external_download",
        "auth_required": False,
        "endpoint": "https://download.gebco.net/",
        "variables": ["elevation"],
        "cadence": "static",
        "resolution": "15 arc-second",
        "notes": "Download regional NetCDF tiles from GEBCO portal and inspect directly in OceanDSH.",
    },
]


CURATED_ARGO_FLOATS: list[dict[str, Any]] = [
    {
        "dac": "csio",
        "wmo": "2902821",
        "cycle": 5,
        "mode": "D",
        "lat": 16.42,
        "lon": 115.64,
        "region": "South China Sea / Western Pacific",
        "notes": "Delayed-mode SCS/Western Pacific float.",
    },
    {
        "dac": "jma",
        "wmo": "2903352",
        "cycle": 12,
        "mode": "D",
        "lat": 30.18,
        "lon": 136.48,
        "region": "Kuroshio Extension",
        "notes": "Delayed-mode Kuroshio Extension float.",
    },
    {
        "dac": "incois",
        "wmo": "2902268",
        "cycle": 10,
        "mode": "D",
        "lat": 13.52,
        "lon": 88.24,
        "region": "Bay of Bengal",
        "notes": "Delayed-mode Bay of Bengal float.",
    },
    {
        "dac": "coriolis",
        "wmo": "6902746",
        "cycle": 1,
        "mode": "D",
        "lat": 39.82,
        "lon": 4.46,
        "region": "Western Mediterranean / North Atlantic",
        "notes": "Verified delayed-mode core profile (109 valid levels).",
    },
    {
        "dac": "aoml",
        "wmo": "5906468",
        "cycle": 10,
        "mode": "D",
        "lat": 21.48,
        "lon": -66.02,
        "region": "Tropical / Subtropical North Atlantic",
        "notes": "Delayed-mode core/BGC reference float.",
    },
    {
        "dac": "csiro",
        "wmo": "5906319",
        "cycle": 15,
        "mode": "D",
        "lat": -52.40,
        "lon": 141.20,
        "region": "Southern Ocean (Antarctic Circumpolar)",
        "notes": "Delayed-mode Southern Ocean profile.",
    },
]


CF_SEMANTIC_MAP: dict[str, dict[str, str]] = {
    "sea_surface_temperature": {"meaning": "Sea Surface Temperature (SST)", "canonical_unit": "degree_C", "cmap": "thermal"},
    "sea_water_temperature": {"meaning": "In-situ Sea Water Temperature", "canonical_unit": "degree_C", "cmap": "thermal"},
    "sea_water_conservative_temperature": {"meaning": "TEOS-10 Conservative Temperature", "canonical_unit": "degree_C", "cmap": "thermal"},
    "sea_water_potential_temperature": {"meaning": "Potential Temperature", "canonical_unit": "degree_C", "cmap": "thermal"},
    "sea_surface_temperature_anomaly": {"meaning": "SST Anomaly", "canonical_unit": "degree_C", "cmap": "balance"},
    "sea_water_salinity": {"meaning": "Practical Salinity", "canonical_unit": "1", "cmap": "haline"},
    "sea_water_practical_salinity": {"meaning": "Practical Salinity (PSS-78)", "canonical_unit": "PSU", "cmap": "haline"},
    "sea_water_absolute_salinity": {"meaning": "TEOS-10 Absolute Salinity", "canonical_unit": "g kg-1", "cmap": "haline"},
    "sea_surface_height_above_geoid": {"meaning": "Absolute Dynamic Topography / SSH", "canonical_unit": "m", "cmap": "balance"},
    "sea_surface_height_above_sea_level": {"meaning": "Sea Level Anomaly (SLA)", "canonical_unit": "m", "cmap": "balance"},
    "eastward_sea_water_velocity": {"meaning": "Zonal Ocean Current (u)", "canonical_unit": "m s-1", "cmap": "balance"},
    "northward_sea_water_velocity": {"meaning": "Meridional Ocean Current (v)", "canonical_unit": "m s-1", "cmap": "balance"},
    "sea_water_speed": {"meaning": "Ocean Current Speed", "canonical_unit": "m s-1", "cmap": "speed"},
    "mass_concentration_of_chlorophyll_a_in_sea_water": {"meaning": "Chlorophyll-a Concentration", "canonical_unit": "mg m-3", "cmap": "algae"},
    "mole_concentration_of_dissolved_molecular_oxygen_in_sea_water": {"meaning": "Dissolved Oxygen", "canonical_unit": "umol kg-1", "cmap": "oxy"},
    "sea_water_pressure": {"meaning": "Sea Water Pressure", "canonical_unit": "dbar", "cmap": "deep"},
    "sea_water_sigma_t": {"meaning": "Potential Density Anomaly (sigma-0)", "canonical_unit": "kg m-3", "cmap": "dense"},
    "sea_ice_area_fraction": {"meaning": "Sea Ice Concentration", "canonical_unit": "1", "cmap": "ice"},
}


def get_catalog() -> dict[str, Any]:
    """Return full oceanographic presets, data sources, and curated Argo references."""
    return {
        "basins": list(BASIN_PRESETS.values()),
        "sources": DATA_SOURCES,
        "curated_argo": CURATED_ARGO_FLOATS,
        "cf_dictionary": CF_SEMANTIC_MAP,
    }
