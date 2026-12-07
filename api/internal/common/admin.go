package common

import (
	"net/http"
)

func WriteAdminUnavailable(w http.ResponseWriter, r *http.Request) {
	WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "administrative data is temporarily unavailable")
}
