package testsupport

import (
	"errors"
	"net/http/httptest"
	"time"
)

type TileMetricWriter struct {
	*httptest.ResponseRecorder
	Delay time.Duration `json:"-"`
	Fail  bool          `json:"-"`
}

func (w TileMetricWriter) Write(body []byte) (int, error) {
	time.Sleep(w.Delay)
	if w.Fail {
		return 0, errors.New("client disconnected")
	}
	return w.ResponseRecorder.Write(body)
}
