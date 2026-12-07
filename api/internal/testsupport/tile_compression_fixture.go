package testsupport

import (
	"errors"
	"net/http/httptest"

	"google.golang.org/protobuf/encoding/protowire"
)

// Synthetic MVT v2: separate identified point features, no private route data.
func SyntheticCompressionTile() []byte {
	layer := protowire.AppendString(protowire.AppendTag(nil, 1, protowire.BytesType), "routes")
	layer = protowire.AppendVarint(protowire.AppendTag(layer, 15, protowire.VarintType), 2)
	layer = protowire.AppendVarint(protowire.AppendTag(layer, 5, protowire.VarintType), 4096)
	for id := uint64(1); id <= 30000; id++ {
		feature := protowire.AppendVarint(protowire.AppendTag(nil, 1, protowire.VarintType), id)
		feature = protowire.AppendVarint(protowire.AppendTag(feature, 3, protowire.VarintType), 1)
		feature = protowire.AppendBytes(protowire.AppendTag(feature, 4, protowire.BytesType), []byte{9, 2, 2})
		layer = protowire.AppendBytes(protowire.AppendTag(layer, 2, protowire.BytesType), feature)
	}
	return protowire.AppendBytes(protowire.AppendTag(nil, 3, protowire.BytesType), layer)
}

type TileCompressionWriter struct {
	*httptest.ResponseRecorder
	Entered chan struct{} `json:"-"`
	Resume  chan struct{} `json:"-"`
	Writes  int           `json:"-"`
	FailAt  int           `json:"-"`
	BlockAt int           `json:"-"`
}

func (w *TileCompressionWriter) Write(body []byte) (int, error) {
	w.Writes++
	if w.Entered != nil && w.Writes == max(w.BlockAt, 1) {
		close(w.Entered)
		<-w.Resume
	}
	if w.Writes == w.FailAt {
		return 0, errors.New("private writer error must not be logged")
	}
	return w.ResponseRecorder.Write(body)
}
