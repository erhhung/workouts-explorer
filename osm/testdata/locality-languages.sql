\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA locality_language_fixture;
SET search_path=locality_language_fixture,public;
CREATE TABLE ways(way_id bigint,version integer,tags jsonb,node_ids jsonb,geom geometry(LineString,4326));
CREATE TABLE boundaries(relation_id bigint,version integer,tags jsonb,geom geometry(MultiPolygon,4326));
CREATE TABLE park_ways(way_id bigint,version integer,tags jsonb,geom geometry(MultiPolygon,4326));
CREATE TABLE park_relations(relation_id bigint,version integer,tags jsonb,geom geometry(MultiPolygon,4326));
CREATE TABLE education_ways(LIKE park_ways);
CREATE TABLE education_relations(LIKE park_relations);
INSERT INTO boundaries VALUES
 (1,1,'{"boundary":"administrative","admin_level":"4","name":"臺北市","name:en":"Taipei"}',ST_Multi(ST_MakeEnvelope(0,0,2,2,4326))),
 (2,1,'{"boundary":"administrative","admin_level":"7","name":"信義區","name:en":"Xinyi District"}',ST_Multi(ST_MakeEnvelope(0,0,1,1,4326))),
 (3,1,'{"boundary":"administrative","admin_level":"4","name":"宜蘭縣","name:en":"Yilan County"}',ST_Multi(ST_MakeEnvelope(3,0,5,2,4326))),
 (4,1,'{"boundary":"administrative","admin_level":"8","name":"宜蘭市","name:en":"Yilan City"}',ST_Multi(ST_MakeEnvelope(3,0,4,2,4326))),
 (5,1,'{"boundary":"administrative","admin_level":"8","name":"蘇澳鎮","name:en":"Suao Township","place":"town"}',ST_Multi(ST_MakeEnvelope(4,0,5,2,4326)));
\set OSM_BUILD_SCHEMA locality_language_fixture
\set OSM_REGION_ID geofabrik:taiwan
\ir ../batches/postprocess.sql
DO $verify$ BEGIN
 IF (SELECT count(*) FROM localities)<>3 OR EXISTS(SELECT 1 FROM localities WHERE relation_id IN(2,5)) THEN
  RAISE EXCEPTION 'Taiwan city/county scope picked a district or township';END IF;
 IF locality_kind('{"admin_level":"5","place":"city","name":"Semantic City"}','ZZ')<>'city'
 OR locality_kind('{"admin_level":"9","border_type":"county","name":"Semantic County"}','ZZ')<>'county'
 OR locality_kind('{"admin_level":"4","place":"state","name":"Unknown State"}','ZZ') IS NOT NULL THEN
  RAISE EXCEPTION 'semantic locality classification depends on fixed level numbers';END IF;
 IF (SELECT relation_id FROM localities WHERE ST_Covers(geom,ST_SetSRID(ST_Point(0.5,0.5),4326)) ORDER BY CASE tags->>'workouts:locality_kind' WHEN 'city' THEN 0 ELSE 1 END,admin_level DESC,ST_Area(geom),relation_id LIMIT 1)<>1
 OR (SELECT relation_id FROM localities WHERE ST_Covers(geom,ST_SetSRID(ST_Point(3.5,0.5),4326)) ORDER BY CASE tags->>'workouts:locality_kind' WHEN 'city' THEN 0 ELSE 1 END,admin_level DESC,ST_Area(geom),relation_id LIMIT 1)<>4
 OR (SELECT relation_id FROM localities WHERE ST_Covers(geom,ST_SetSRID(ST_Point(4.5,0.5),4326)) ORDER BY CASE tags->>'workouts:locality_kind' WHEN 'city' THEN 0 ELSE 1 END,admin_level DESC,ST_Area(geom),relation_id LIMIT 1)<>3 THEN
  RAISE EXCEPTION 'city preference or county fallback failed';END IF;
 IF (SELECT tags->>'name:en' FROM localities WHERE relation_id=1)<>'Taipei' OR (SELECT name FROM localities WHERE relation_id=1)<>'臺北市' THEN RAISE EXCEPTION 'bilingual source labels were lost';END IF;
END;$verify$;
ROLLBACK;
