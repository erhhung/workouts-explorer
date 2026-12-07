package testsupport

import (
	"net/http"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
)

func RouteJobRequest(handler http.Handler, method, path, body, credential, csrf string, cookie bool) EndpointCall {
	call := CallEndpoint(method, path, body, "", csrf)
	if cookie {
		call.Request.AddCookie(&http.Cookie{Name: apicore.SessionCookieName, Value: credential})
	} else if credential != "" {
		call.Request.Header.Set("Authorization", "Bearer "+credential)
	}
	handler.ServeHTTP(call.Recorder, call.Request)
	return call
}
