package coverage

import (
	"bytes"
	"container/heap"
	"context"
	"fmt"
	"net"
	"sort"

	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/google/uuid"
)

type osmExpansionNode struct {
	id       uuid.UUID
	distance float64
}

type osmExpansionQueue []osmExpansionNode

func (q osmExpansionQueue) Len() int { return len(q) }
func (q osmExpansionQueue) Less(i, j int) bool {
	if q[i].distance != q[j].distance {
		return q[i].distance < q[j].distance
	}
	return bytes.Compare(q[i].id[:], q[j].id[:]) < 0
}
func (q osmExpansionQueue) Swap(i, j int)   { q[i], q[j] = q[j], q[i] }
func (q *osmExpansionQueue) Push(value any) { *q = append(*q, value.(osmExpansionNode)) }
func (q *osmExpansionQueue) Pop() any {
	last := len(*q) - 1
	value := (*q)[last]
	*q = (*q)[:last]
	return value
}

type osmExpansionEdge struct {
	other  uuid.UUID
	length float64
}

func expandOSMGraph(ctx context.Context, topology osmTopology, segments map[uuid.UUID]physicalSegment, policy pathPolicy, options OSMEvaluationOptions, maxDistance float64, stats *OSMEvaluationStats) error {
	policy = policy.withDecodedTags()
	if err := ctx.Err(); err != nil {
		return err
	}
	options.Diagnostics.Graph(0, len(segments), 0)
	if len(segments) > options.MaxGraphEdges {
		return &OSMEvaluationLimitError{Field: "graph edge", Limit: options.MaxGraphEdges}
	}
	var checks uint
	g := compiledGraph{ctx: ctx}
	bestDistance := make(map[uuid.UUID]float64)
	adjacency := make(map[uuid.UUID][]osmExpansionEdge)
	queue := &osmExpansionQueue{}
	layers := 0
	if options.Diagnostics != nil {
		defer func() { options.Diagnostics.Graph(len(bestDistance), len(segments), layers) }()
	}
	for _, segment := range segments {
		if g.canceled(&checks) {
			return ctx.Err()
		}
		for _, node := range []uuid.UUID{segment.startNode, segment.endNode} {
			if _, seen := bestDistance[node]; !seen {
				bestDistance[node] = 0
				heap.Push(queue, osmExpansionNode{node, 0})
			}
		}
	}
	for {
		if len(bestDistance) > options.MaxGraphNodes {
			return &OSMEvaluationLimitError{Field: "graph node", Limit: options.MaxGraphNodes}
		}
		unfetched := make(map[uuid.UUID]struct{})
		// Settle distance improvements through loaded edges before discovering more
		// topology. Re-querying those nodes consumed the layer budget on short chains.
		for queue.Len() > 0 {
			if g.canceled(&checks) {
				return ctx.Err()
			}
			node := heap.Pop(queue).(osmExpansionNode)
			if node.distance != bestDistance[node.id] {
				continue
			}
			edges, loaded := adjacency[node.id]
			if !loaded {
				unfetched[node.id] = struct{}{}
				continue
			}
			for _, edge := range edges {
				if g.canceled(&checks) {
					return ctx.Err()
				}
				distance := node.distance + edge.length
				prior, seen := bestDistance[edge.other]
				if distance > maxDistance || seen && distance >= prior {
					continue
				}
				if !seen && len(bestDistance) >= options.MaxGraphNodes {
					return &OSMEvaluationLimitError{Field: "graph node", Limit: options.MaxGraphNodes}
				}
				bestDistance[edge.other] = distance
				heap.Push(queue, osmExpansionNode{edge.other, distance})
			}
		}
		if len(unfetched) == 0 {
			break
		}
		// Each node's complete adjacency is loaded once. Overflow-only batch
		// splitting adds at most one failed call per split, bounded by node count.
		frontier := make([]uuid.UUID, 0, len(unfetched))
		for node := range unfetched {
			frontier = append(frontier, node)
		}
		sort.Slice(frontier, func(i, j int) bool { return bytes.Compare(frontier[i][:], frontier[j][:]) < 0 })
		for start := 0; start < len(frontier); start += 256 {
			if err := ctx.Err(); err != nil {
				return err
			}
			end := min(len(frontier), start+256)
			for _, node := range frontier[start:end] {
				adjacency[node] = nil
			}
			options.Diagnostics.Graph(len(bestDistance), len(segments), layers)
			err := visitOSMIncidentEdges(ctx, topology, frontier[start:end], func(edge osm.MatcherIncidentEdge) error {
				if g.canceled(&checks) {
					return ctx.Err()
				}
				segment := physicalFromEdge(edge)
				segment.policy = policy
				if policy.sharedAccessPolicy() {
					tags, err := options.residentialTags(segment.tags, segment.generation)
					if err != nil {
						return err
					}
					segment.tags = tags
				}
				if !policy.transitionEligible(segment.highway, segment.tags) {
					return nil
				}
				other := segment.startNode
				if other == edge.RequestedNodeID {
					other = segment.endNode
				} else if segment.endNode != edge.RequestedNodeID {
					return fmt.Errorf("OSM incident edge is disconnected from its requested graph node")
				}
				if !finite(segment.length) || segment.length <= 0 {
					return fmt.Errorf("OSM incident edge has an invalid length")
				}
				segment.transitionOnly = !policy.eligible(segment.highway, segment.tags)
				tags := policy.decodedTags(segment.tags)
				segment.continuityConnector = segment.transitionOnly && pedestrianContinuityConnector(segment.highway, tags)
				segment.drivewayConnector = segment.transitionOnly && pedestrianDriveway(segment.highway, tags)
				segment.accessoryConnector = segment.transitionOnly && pedestrianAccessoryConnector(segment.highway, tags)
				segment.parkingAisleConnector = segment.transitionOnly && pedestrianParkingAisle(segment.highway, tags)
				if _, known := segments[segment.id]; !known && len(segments) >= options.MaxGraphEdges {
					return &OSMEvaluationLimitError{Field: "graph edge", Limit: options.MaxGraphEdges}
				}
				segments[segment.id] = segment
				adjacency[edge.RequestedNodeID] = append(adjacency[edge.RequestedNodeID], osmExpansionEdge{other, segment.length})
				return nil
			}, options.Diagnostics)
			if err != nil {
				return err
			}
			for _, node := range frontier[start:end] {
				heap.Push(queue, osmExpansionNode{node, bestDistance[node]})
			}
		}
		layers++
		stats.ExpansionLayers = layers
	}
	stats.GraphNodeCount, stats.GraphEdgeCount = len(bestDistance), len(segments)
	return ctx.Err()
}

// Incident rows include both endpoints and already-loaded edges. Split overflowing
// replies instead of treating those rows as newly admitted physical graph edges.
func visitOSMIncidentEdges(ctx context.Context, topology osmTopology, nodes []uuid.UUID, visit func(osm.MatcherIncidentEdge) error, observers ...*EvaluationDiagnostics) error {
	var diagnostics *EvaluationDiagnostics
	if len(observers) > 0 {
		diagnostics = observers[0]
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	diagnostics.Read(EvaluationIncidentRead)
	rows, err := topology.IncidentEdges(ctx, nodes, osm.MaxMatcherIncidentEdges)
	diagnostics.IncidentRows(len(rows))
	if stopped := ctx.Err(); stopped != nil {
		return stopped
	}
	if err == nil {
		diagnostics.Enter(EvaluationGraphExpand)
	}
	if err == nil && len(rows) > osm.MaxMatcherIncidentEdges {
		return fmt.Errorf("OSM incident reply exceeded its declared row bound")
	}
	if err != nil {
		if len(nodes) <= 1 || !splittableIncidentOverflow(err) {
			return err
		}
		rows = nil
		middle := len(nodes) / 2
		if err = visitOSMIncidentEdges(ctx, topology, nodes[:middle], visit, diagnostics); err != nil {
			return err
		}
		return visitOSMIncidentEdges(ctx, topology, nodes[middle:], visit, diagnostics)
	}
	requested := make(map[uuid.UUID]bool, len(nodes))
	for _, node := range nodes {
		requested[node] = true
	}
	for _, row := range rows {
		if err := ctx.Err(); err != nil {
			return err
		}
		if !requested[row.RequestedNodeID] {
			return fmt.Errorf("OSM incident edge returned an unrequested graph node")
		}
		if err := visit(row); err != nil {
			return err
		}
	}
	return nil
}

func splittableIncidentOverflow(err error) bool {
	for depth := 0; err != nil && depth < 256; depth++ {
		if _, ok := err.(net.Error); ok {
			return false
		}
		if _, ok := err.(interface{ Unwrap() []error }); ok {
			return false
		}
		if overflow, ok := err.(*osm.MatcherOverflowError); ok {
			return overflow != nil && overflow.Operation == "incident edges" && overflow.Limit == osm.MaxMatcherIncidentEdges
		}
		if err == context.Canceled || err == context.DeadlineExceeded {
			return false
		}
		wrapped, ok := err.(interface{ Unwrap() error })
		if !ok {
			return false
		}
		err = wrapped.Unwrap()
	}
	return false
}
