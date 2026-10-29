import {
  stateFromAbbrOrName,
  stateFromFips,
  type PlaceInput,
  type ResolvedPlace,
  type ApiResult,
} from "./model";

const CENSUS = "https://geocoding.geo.census.gov/geocoder/geographies";
const TIGER_CURRENT =
  "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer";
const TIGER_LEG =
  "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Legislative/MapServer";

const CD_119_LAYER = 4;
const ZCTA_LAYER = 2;
const SLDU_LAYER = 56;
const SLDL_LAYER = 58;

type GeoAttrs = Record<string, unknown>;

function fail(message: string): ApiResult<ResolvedPlace> {
  return { ok: false, code: "api_error", source: "Census", message };
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function text(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`Census returned ${response.status}`);
  }
  return response.json();
}

async function arcgis(url: string, body: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Census map service returned ${response.status}`);
  return response.json();
}

function featuresOf(payload: unknown): GeoAttrs[] {
  const root = payload && typeof payload === "object" ? (payload as { features?: unknown; error?: unknown }) : null;
  if (!root || root.error) return [];
  if (!Array.isArray(root.features)) return [];
  return root.features
    .map((feature) => {
      const attrs = (feature as { attributes?: unknown }).attributes;
      return attrs && typeof attrs === "object" ? (attrs as GeoAttrs) : null;
    })
    .filter((row): row is GeoAttrs => Boolean(row));
}

function districtNumber(attrs: GeoAttrs): string | null {
  const base = text(attrs.BASENAME) ?? "";
  const name = text(attrs.NAME) ?? "";
  if (/at large|delegate district/i.test(base) || /at large|delegate district/i.test(name)) return "0";
  if (/^\d+$/.test(base)) return String(Number(base));
  const match = name.match(/(\d+)\s*$/);
  if (match) return String(Number(match[1]));
  return null;
}

function layerRows(geographies: Record<string, unknown>, pattern: RegExp): GeoAttrs[] {
  for (const [key, value] of Object.entries(geographies)) {
    if (pattern.test(key) && Array.isArray(value)) {
      return value.filter((row): row is GeoAttrs => Boolean(row) && typeof row === "object");
    }
  }
  return [];
}

function firstLayer(geographies: Record<string, unknown>, pattern: RegExp): GeoAttrs | null {
  return layerRows(geographies, pattern)[0] ?? null;
}

async function pointLayer(layerUrl: string, lat: number, lng: number): Promise<GeoAttrs[]> {
  const payload = await arcgis(layerUrl, {
    geometry: `${lng},${lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "BASENAME,NAME,STATE,GEOID",
    returnGeometry: "false",
    f: "json",
  });
  return featuresOf(payload);
}

function uniqueDistricts(rows: GeoAttrs[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    const state = text(row.STATE) ?? "";
    const district = districtNumber(row) ?? text(row.BASENAME) ?? text(row.NAME) ?? "";
    if (district) ids.add(`${state}:${district}`);
  }
  return [...ids];
}

type Draft = {
  lat: number | null;
  lng: number | null;
  precise: boolean;
  stateAbbr: string | null;
  stateName: string | null;
  county: string | null;
  placeName: string | null;
  cd: string | null;
  cdName: string | null;
  cdCrosses: boolean;
  sldu: string | null;
  slduName: string | null;
  slduCrosses: boolean;
  sldl: string | null;
  sldlName: string | null;
  sldlCrosses: boolean;
};

function emptyDraft(): Draft {
  return {
    lat: null,
    lng: null,
    precise: false,
    stateAbbr: null,
    stateName: null,
    county: null,
    placeName: null,
    cd: null,
    cdName: null,
    cdCrosses: false,
    sldu: null,
    slduName: null,
    slduCrosses: false,
    sldl: null,
    sldlName: null,
    sldlCrosses: false,
  };
}

function applyCensusGeographies(draft: Draft, geographies: Record<string, unknown>) {
  const state = firstLayer(geographies, /^States$/);
  const fromFips = stateFromFips(text(state?.STATE) ?? text(state?.GEOID));
  const fromName = stateFromAbbrOrName(text(state?.NAME) ?? text(state?.BASENAME));
  const resolved = fromFips ?? fromName;
  if (resolved) {
    draft.stateAbbr = resolved.abbr;
    draft.stateName = resolved.name;
  }
  const county = firstLayer(geographies, /^Counties$/);
  draft.county = text(county?.NAME) ?? (text(county?.BASENAME) ? `${text(county?.BASENAME)} County` : null);
  const place = firstLayer(geographies, /Incorporated Places/);
  draft.placeName = text(place?.BASENAME) ?? text(place?.NAME);
  const sldu = firstLayer(geographies, /State Legislative Districts - Upper/);
  if (sldu) {
    draft.sldu = districtNumber(sldu);
    draft.slduName = text(sldu.NAME);
  }
  const sldl = firstLayer(geographies, /State Legislative Districts - Lower/);
  if (sldl) {
    draft.sldl = districtNumber(sldl);
    draft.sldlName = text(sldl.NAME);
  }
}

async function apply119th(draft: Draft) {
  if (draft.lat == null || draft.lng == null) return;
  const rows = await pointLayer(`${TIGER_LEG}/${CD_119_LAYER}/query`, draft.lat, draft.lng);
  const row = rows[0];
  if (!row) return;
  draft.cd = districtNumber(row);
  draft.cdName = text(row.NAME);
  if (!draft.stateAbbr) {
    const state = stateFromFips(text(row.STATE));
    if (state) {
      draft.stateAbbr = state.abbr;
      draft.stateName = state.name;
    }
  }
}

async function geocodeStructured(input: PlaceInput, draft: Draft) {
  const url = new URL(`${CENSUS}/address`);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");
  url.searchParams.set("street", input.street);
  url.searchParams.set("city", input.city);
  url.searchParams.set("state", input.state);
  if (input.zip) url.searchParams.set("zip", input.zip);
  const payload = (await getJson(url.toString())) as {
    result?: { addressMatches?: { coordinates?: { x?: number; y?: number }; geographies?: Record<string, unknown> }[] };
  };
  const match = payload.result?.addressMatches?.[0];
  if (!match?.coordinates || match.coordinates.x == null || match.coordinates.y == null) {
    throw new Error("No Census match for that street address.");
  }
  draft.lat = match.coordinates.y;
  draft.lng = match.coordinates.x;
  draft.precise = true;
  if (match.geographies) applyCensusGeographies(draft, match.geographies);
}

async function geocodeOneline(line: string, draft: Draft) {
  const url = new URL(`${CENSUS}/onelineaddress`);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");
  url.searchParams.set("address", line);
  const payload = (await getJson(url.toString())) as {
    result?: { addressMatches?: { matchedAddress?: string; coordinates?: { x?: number; y?: number }; geographies?: Record<string, unknown> }[] };
  };
  const match = payload.result?.addressMatches?.[0];
  if (!match?.coordinates || match.coordinates.x == null || match.coordinates.y == null) {
    throw new Error("No Census match for that address.");
  }
  draft.lat = match.coordinates.y;
  draft.lng = match.coordinates.x;
  draft.precise = true;
  if (match.geographies) applyCensusGeographies(draft, match.geographies);
}

async function geocodeCoordinates(lat: number, lng: number, draft: Draft) {
  const url = new URL(`${CENSUS}/coordinates`);
  url.searchParams.set("benchmark", "Public_AR_Current");
  url.searchParams.set("vintage", "Current_Current");
  url.searchParams.set("format", "json");
  url.searchParams.set("x", String(lng));
  url.searchParams.set("y", String(lat));
  const payload = (await getJson(url.toString())) as { result?: { geographies?: Record<string, unknown> } };
  draft.lat = lat;
  draft.lng = lng;
  draft.precise = true;
  if (payload.result?.geographies) applyCensusGeographies(draft, payload.result.geographies);
}

async function geocodeZip(zip: string, draft: Draft) {
  const payload = await arcgis(`${TIGER_CURRENT}/${ZCTA_LAYER}/query`, {
    where: `ZCTA5='${zip}'`,
    outFields: "ZCTA5,INTPTLAT,INTPTLON",
    returnGeometry: "true",
    geometryPrecision: "4",
    maxAllowableOffset: "0.001",
    outSR: "4326",
    f: "json",
  });
  const root = payload as {
    features?: { attributes?: GeoAttrs; geometry?: { rings?: number[][][] } }[];
    error?: { message?: string };
  };
  if (root.error) throw new Error(root.error.message || "ZIP lookup failed.");
  const feature = root.features?.[0];
  const lat = num(feature?.attributes?.INTPTLAT);
  const lng = num(feature?.attributes?.INTPTLON);
  if (lat == null || lng == null || !feature?.geometry?.rings) {
    throw new Error("Census has no ZIP Code Tabulation Area for that ZIP. Add a street, city, and state.");
  }
  draft.lat = lat;
  draft.lng = lng;
  draft.precise = false;
  await geocodeCoordinates(lat, lng, draft);
  draft.precise = false;
  const geometry = JSON.stringify({ rings: feature.geometry.rings });
  const [cds, sldus, sldls] = await Promise.all([
    intersect(`${TIGER_LEG}/${CD_119_LAYER}/query`, geometry),
    intersect(`${TIGER_CURRENT}/${SLDU_LAYER}/query`, geometry),
    intersect(`${TIGER_CURRENT}/${SLDL_LAYER}/query`, geometry),
  ]);
  draft.cdCrosses = uniqueDistricts(cds).length > 1;
  draft.slduCrosses = uniqueDistricts(sldus).length > 1;
  draft.sldlCrosses = uniqueDistricts(sldls).length > 1;
  if (draft.cdCrosses) {
    draft.cd = null;
    draft.cdName = null;
  }
  if (draft.slduCrosses) {
    draft.sldu = null;
    draft.slduName = null;
  }
  if (draft.sldlCrosses) {
    draft.sldl = null;
    draft.sldlName = null;
  }
}

async function intersect(url: string, geometry: string): Promise<GeoAttrs[]> {
  const payload = await arcgis(url, {
    geometry,
    geometryType: "esriGeometryPolygon",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "BASENAME,NAME,STATE,GEOID",
    returnGeometry: "false",
    f: "json",
  });
  return featuresOf(payload);
}

function labelFor(input: PlaceInput, draft: Draft): string {
  if (input.oneline && !input.street) return input.oneline;
  const parts = [input.street, input.city, input.state, input.zip].filter(Boolean);
  if (parts.length) return parts.join(", ");
  if (draft.placeName && draft.stateAbbr) return `${draft.placeName}, ${draft.stateAbbr}`;
  if (input.lat != null && input.lng != null) return "Current location";
  return "Saved address";
}

export async function resolvePlaceImpl(input: PlaceInput): Promise<ApiResult<ResolvedPlace>> {
  const oneline = input.oneline.trim().slice(0, 150);
  const street = input.street.trim().slice(0, 100);
  const city = input.city.trim().slice(0, 60);
  const stateRaw = input.state.trim().slice(0, 40);
  const zip = input.zip.trim();
  const state = stateFromAbbrOrName(stateRaw);
  const zipOnly = /^\d{5}$/.test(zip) && !street && !oneline && input.lat == null;
  const hasPoint = input.lat != null && input.lng != null && Number.isFinite(input.lat) && Number.isFinite(input.lng);

  if (!hasPoint && !oneline && !street && !zip) {
    return {
      ok: false,
      code: "bad_input",
      source: "Census",
      message: "Enter a ZIP, a street address, or use your location.",
    };
  }
  if (zip && !/^\d{5}$/.test(zip)) {
    return { ok: false, code: "bad_input", source: "Census", message: "ZIP must be 5 digits." };
  }
  if (street && (!city || !state) && !zip) {
    return {
      ok: false,
      code: "bad_input",
      source: "Census",
      message: "Add a city and state with the street.",
    };
  }

  const draft = emptyDraft();
  if (state) {
    draft.stateAbbr = state.abbr;
    draft.stateName = state.name;
  }

  try {
    if (hasPoint && !street && !oneline) {
      await geocodeCoordinates(input.lat as number, input.lng as number, draft);
    } else if (street && (city || state || zip)) {
      await geocodeStructured(
        { ...input, street, city, state: state?.abbr ?? stateRaw, zip, oneline },
        draft,
      );
    } else if (oneline && !/^\d{5}$/.test(oneline)) {
      const embeddedZip = oneline.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] ?? "";
      try {
        await geocodeOneline(oneline, draft);
      } catch (error) {
        if (!embeddedZip) throw error;
        await geocodeZip(embeddedZip, draft);
        draft.precise = false;
      }
    } else if (/^\d{5}$/.test(oneline) || zipOnly || (zip && !street && !oneline)) {
      await geocodeZip(oneline.match(/^\d{5}$/)?.[0] ?? zip, draft);
    } else if (city && state) {
      try {
        await geocodeOneline(`${city}, ${state.abbr}${zip ? " " + zip : ""}`, draft);
        draft.precise = false;
      } catch (error) {
        if (!zip) throw error;
        await geocodeZip(zip, draft);
        draft.precise = false;
      }
    } else {
      return fail("Add a street, a city and state, or a 5-digit ZIP.");
    }
    if (!draft.cdCrosses) await apply119th(draft);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Census lookup failed.";
    const network = /fetch|network|timeout|aborted/i.test(message);
    return {
      ok: false,
      code: network ? "network" : "api_error",
      source: "Census",
      message: network ? "Network error reaching the Census geocoder." : message,
    };
  }

  const needsStreet = !draft.precise && (draft.cdCrosses || draft.slduCrosses || draft.sldlCrosses);
  const place: ResolvedPlace = {
    input: {
      oneline,
      street,
      city,
      state: state?.abbr ?? stateRaw.toUpperCase(),
      zip: zip || (oneline.match(/^\d{5}$/)?.[0] ?? ""),
      lat: input.lat,
      lng: input.lng,
    },
    queryLabel: labelFor({ ...input, oneline, street, city, state: draft.stateAbbr ?? stateRaw, zip }, draft),
    precise: draft.precise,
    lat: draft.lat,
    lng: draft.lng,
    stateAbbr: draft.stateAbbr,
    stateName: draft.stateName,
    cd: draft.cd,
    cdName: draft.cdName,
    cdCrosses: draft.cdCrosses,
    sldu: draft.sldu,
    slduName: draft.slduName,
    slduCrosses: draft.slduCrosses,
    sldl: draft.sldl,
    sldlName: draft.sldlName,
    sldlCrosses: draft.sldlCrosses,
    county: draft.county,
    placeName: draft.placeName,
    needsStreet,
    crossNote: needsStreet ? "This ZIP crosses districts — add a street." : null,
    resolvedAt: Date.now(),
  };
  return { ok: true, data: place, fetchedAt: place.resolvedAt };
}
