-- Run with OSM_BUILD_SCHEMA set by psql variable after osm2pgsql completes.
\if :{?OSM_REGION_ID}
\else
\set OSM_REGION_ID ''
\endif
SELECT set_config('workouts_explorer.osm_region_id', :'OSM_REGION_ID', false);

CREATE OR REPLACE FUNCTION :"OSM_BUILD_SCHEMA".locality_kind(tags jsonb,country_code text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $function$
 WITH metadata AS (
  SELECT CASE WHEN tags->>'admin_level' ~ '^[0-9]{1,2}$' THEN (tags->>'admin_level')::integer END level,
   lower(btrim(COALESCE(tags->>'place',''))) place,
   lower(btrim(COALESCE(tags->>'border_type',tags->>'designation',''))) border_type,
   btrim(COALESCE(tags->>'name','')) native_name,lower(btrim(COALESCE(tags->>'name:en',''))) english_name
 ), profiles(country,city_levels,county_levels) AS (
  VALUES ('US',ARRAY[8],ARRAY[6]),('TW',ARRAY[4,8],ARRAY[4]),
   ('JP',ARRAY[7],ARRAY[6]),('DE',ARRAY[8],ARRAY[6]),('CA',ARRAY[8],ARRAY[6]),
   ('IL-PS',ARRAY[8],ARRAY[6])
 ) SELECT CASE
  WHEN country_code='TW' AND level=8 THEN CASE WHEN place='city' OR border_type IN('city','municipality','municipal') OR native_name ~ '市$' OR english_name ~ ' city$' THEN 'city' END
  WHEN country_code='TW' AND level=4 THEN CASE WHEN place='city' OR border_type IN('city','municipality','municipal') OR native_name ~ '市$' OR english_name ~ ' city$' THEN 'city' ELSE 'county' END
  WHEN place IN('city','town','municipality') OR border_type IN('city','town','municipality','municipal','kreisfreie_stadt') THEN 'city'
  WHEN place='county' OR border_type IN('county','parish') OR english_name ~ ' county$' THEN 'county'
  WHEN level=ANY(profiles.city_levels) THEN 'city'
  WHEN level=ANY(profiles.county_levels) THEN 'county'
 END FROM metadata LEFT JOIN profiles ON profiles.country=country_code
$function$;

CREATE INDEX IF NOT EXISTS ways_geography_gist ON :"OSM_BUILD_SCHEMA".ways
USING gist ((geom::geography));

DROP TABLE IF EXISTS :"OSM_BUILD_SCHEMA".localities;
CREATE TABLE :"OSM_BUILD_SCHEMA".localities AS
WITH country AS (
 SELECT COALESCE(CASE
  WHEN current_setting('workouts_explorer.osm_region_id') ~ '^geofabrik:us(/|$)' OR current_setting('workouts_explorer.osm_region_id')='geofabrik:norcal' THEN 'US'
  WHEN current_setting('workouts_explorer.osm_region_id')='geofabrik:taiwan' THEN 'TW'
  WHEN current_setting('workouts_explorer.osm_region_id') ~ '^geofabrik:japan(/|$)' THEN 'JP'
  WHEN current_setting('workouts_explorer.osm_region_id')='geofabrik:israel-and-palestine' THEN 'IL-PS'
  ELSE CASE WHEN count(DISTINCT tags->>'ISO3166-1:alpha2')=1 THEN min(tags->>'ISO3166-1:alpha2') END END,'') code
 FROM :"OSM_BUILD_SCHEMA".boundaries WHERE tags->>'admin_level'='2'
), candidates AS (
 SELECT boundary.*, :"OSM_BUILD_SCHEMA".locality_kind(boundary.tags,country.code) AS locality_kind
 FROM :"OSM_BUILD_SCHEMA".boundaries boundary CROSS JOIN country
) SELECT
    relation_id,
    version AS relation_version,
    CASE WHEN tags->>'admin_level' ~ '^[0-9]{1,2}$' THEN (tags->>'admin_level')::smallint END AS admin_level,
    COALESCE(NULLIF(btrim(tags->>'name'),''),NULLIF(btrim(tags->>'name:en'),'')) AS name,
    lower(regexp_replace(trim(COALESCE(NULLIF(btrim(tags->>'name'),''),tags->>'name:en')), '[^[:alnum:]]+', ' ', 'g')) AS normalized_name,
    tags || jsonb_build_object('workouts:locality_kind',locality_kind,'workouts:locality_area_m2',ST_Area(geom::geography)) AS tags,
    ST_Multi(geom)::geometry(MultiPolygon, 4326) AS geom
FROM candidates
WHERE geom IS NOT NULL
  AND tags->>'boundary' = 'administrative'
  AND locality_kind IS NOT NULL
  AND COALESCE(NULLIF(btrim(tags->>'name'),''),NULLIF(btrim(tags->>'name:en'),'')) IS NOT NULL
  AND ST_IsValid(geom)
  AND NOT ST_IsEmpty(geom);

ALTER TABLE :"OSM_BUILD_SCHEMA".localities ADD PRIMARY KEY (relation_id);
CREATE INDEX localities_geom_gist ON :"OSM_BUILD_SCHEMA".localities USING gist (geom);

DROP TABLE IF EXISTS :"OSM_BUILD_SCHEMA".park_areas;
CREATE TABLE :"OSM_BUILD_SCHEMA".park_areas AS
WITH candidates AS (
    SELECT 'way'::text AS source_type,
        way_id AS source_id,
        version,
        tags,
        ST_Multi(geom)::geometry(MultiPolygon, 4326) AS geom
    FROM :"OSM_BUILD_SCHEMA".park_ways
    WHERE geom IS NOT NULL

    UNION ALL

    SELECT 'relation', relation_id, version, tags,
        ST_Multi(geom)::geometry(MultiPolygon, 4326)
    FROM :"OSM_BUILD_SCHEMA".park_relations
    WHERE geom IS NOT NULL
), classified AS (
    SELECT candidates.*,
        CASE
            WHEN lower(btrim(tags->>'protection_title')) = 'state park'
              OR lower(btrim(tags->>'park:type')) = 'state_park' THEN 'state_park'
            WHEN lower(tags->>'boundary') = 'national_park'
              OR lower(tags->>'protected_area') = 'national_park'
              OR lower(btrim(tags->>'protection_title')) = 'national park' THEN 'national_park'
            WHEN tags->>'leisure' = 'park' THEN 'local_park'
            WHEN tags->>'leisure' = 'nature_reserve' THEN 'nature_reserve'
            WHEN tags->>'boundary' = 'protected_area' THEN 'protected_area'
        END AS park_kind
    FROM candidates
), measured AS (
    SELECT classified.*,
        COALESCE(NULLIF(btrim(tags->>'name'), ''),NULLIF(btrim(tags->>'name:en'),'')) AS name,
        NULLIF(lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(tags->>'name'),''),tags->>'name:en')), '[[:space:]]+', ' ', 'g')), '') AS normalized_name,
        ST_Area(geom::geography) AS area_m2,
        CASE park_kind WHEN 'state_park' THEN 1 WHEN 'national_park' THEN 1
             WHEN 'local_park' THEN 2 WHEN 'nature_reserve' THEN 3
             WHEN 'protected_area' THEN 4 END AS type_priority
    FROM classified
    WHERE ST_IsValid(geom) AND NOT ST_IsEmpty(geom)
      AND park_kind IS NOT NULL
       AND (park_kind IN ('state_park', 'national_park') OR tags->>'protect_class' IS DISTINCT FROM '2')
)
SELECT source_type, source_id, version, name, normalized_name, park_kind,
    tags, geom, area_m2, type_priority
FROM measured
WHERE name IS NOT NULL
  AND (
    (park_kind = 'local_park' AND area_m2 BETWEEN 500 AND 25000000) OR
    (park_kind = 'nature_reserve' AND area_m2 BETWEEN 1000 AND 10000000) OR
    (park_kind = 'protected_area' AND area_m2 BETWEEN 1000 AND 10000000) OR
    (park_kind = 'state_park' AND area_m2 BETWEEN 1000 AND 100000000000) OR
    (park_kind = 'national_park' AND area_m2 BETWEEN 1000000 AND 100000000000)
);

ALTER TABLE :"OSM_BUILD_SCHEMA".park_areas ADD PRIMARY KEY (source_type, source_id);

CREATE INDEX park_areas_geom_gist ON :"OSM_BUILD_SCHEMA".park_areas USING gist (geom);

DROP TABLE IF EXISTS :"OSM_BUILD_SCHEMA".education_areas;
CREATE TABLE :"OSM_BUILD_SCHEMA".education_areas AS
WITH candidates AS (
    SELECT 'way'::text AS source_type,
        way_id AS source_id,
        version,
        tags,
        ST_Multi(geom)::geometry(MultiPolygon, 4326) AS geom
    FROM :"OSM_BUILD_SCHEMA".education_ways
    WHERE geom IS NOT NULL

    UNION ALL

    SELECT 'relation', relation_id, version, tags,
        ST_Multi(geom)::geometry(MultiPolygon, 4326)
    FROM :"OSM_BUILD_SCHEMA".education_relations
    WHERE geom IS NOT NULL
), measured AS (
    SELECT candidates.*,
        COALESCE(NULLIF(btrim(tags->>'name'), ''),NULLIF(btrim(tags->>'name:en'),'')) AS name,
        NULLIF(lower(regexp_replace(btrim(COALESCE(NULLIF(btrim(tags->>'name'),''),tags->>'name:en')), '[[:space:]]+', ' ', 'g')), '') AS normalized_name,
        CASE
            WHEN tags->>'amenity' IN ('school', 'college', 'university') THEN tags->>'amenity'
            WHEN tags->>'landuse' = 'education' THEN 'education'
        END AS education_kind,
        ST_Area(geom::geography) AS area_m2
    FROM candidates
    WHERE ST_IsValid(geom)
      AND NOT ST_IsEmpty(geom)
)
SELECT source_type, source_id, version, name, normalized_name, education_kind,
    tags, geom, area_m2,
    CASE education_kind WHEN 'school' THEN 1 WHEN 'college' THEN 2 WHEN 'university' THEN 3 ELSE 4 END AS type_priority
FROM measured
WHERE name IS NOT NULL
  AND education_kind IS NOT NULL
  AND (
    (education_kind = 'school' AND area_m2 BETWEEN 1000 AND 20000000) OR
    (education_kind = 'college' AND area_m2 BETWEEN 1000 AND 100000000) OR
    (education_kind = 'university' AND area_m2 BETWEEN 5000 AND 500000000) OR
    (education_kind = 'education' AND area_m2 BETWEEN 1000 AND 500000000)
);

ALTER TABLE :"OSM_BUILD_SCHEMA".education_areas ADD PRIMARY KEY (source_type, source_id);

CREATE INDEX education_areas_geom_gist ON :"OSM_BUILD_SCHEMA".education_areas USING gist (geom);

ANALYZE :"OSM_BUILD_SCHEMA".ways;

ANALYZE :"OSM_BUILD_SCHEMA".localities;

ANALYZE :"OSM_BUILD_SCHEMA".park_areas;

ANALYZE :"OSM_BUILD_SCHEMA".education_areas;
