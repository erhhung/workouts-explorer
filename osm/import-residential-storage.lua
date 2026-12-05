-- Physical storage only: keep importer-v4 extraction/checkpoint semantics intact.
-- Residential scratch is indexed explicitly by its consumer and then dropped.
local root = assert(os.getenv('OSM_IMPORT_ROOT'), 'OSM_IMPORT_ROOT is required')

for _, kind in ipairs({'node', 'way', 'relation'}) do
    local key = 'define_' .. kind .. '_table'
    local define = osm2pgsql[key]
    osm2pgsql[key] = function(name, columns, options)
        if string.match(name, '^residential_') then
            options = options or {}
            options.cluster = 'no'
            options.indexes = {}
        end
        return define(name, columns, options)
    end
end

dofile(root .. '/import-residential.lua')
