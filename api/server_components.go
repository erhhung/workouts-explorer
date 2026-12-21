package api

import (
	"github.com/erhhung/workouts-explorer/api/generated"
	adminaccounts "github.com/erhhung/workouts-explorer/api/internal/admin/accounts"
	announcements "github.com/erhhung/workouts-explorer/api/internal/admin/announcements"
	adminosm "github.com/erhhung/workouts-explorer/api/internal/admin/osm"
	adminpreferences "github.com/erhhung/workouts-explorer/api/internal/admin/preferences"
	adminsettings "github.com/erhhung/workouts-explorer/api/internal/admin/settings"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	publicaccounts "github.com/erhhung/workouts-explorer/api/internal/public/accounts"
	mapsapi "github.com/erhhung/workouts-explorer/api/internal/user/maps"
	sourcesapi "github.com/erhhung/workouts-explorer/api/internal/user/sources"
	statsapi "github.com/erhhung/workouts-explorer/api/internal/user/stats"
	syncapi "github.com/erhhung/workouts-explorer/api/internal/user/sync"
	uploadsapi "github.com/erhhung/workouts-explorer/api/internal/user/uploads"
	workoutsapi "github.com/erhhung/workouts-explorer/api/internal/user/workouts"
)

type adminaccountsHandlers = adminaccounts.Handlers
type announcementsHandlers = announcements.Handlers
type adminosmHandlers = adminosm.Handlers
type adminpreferencesHandlers = adminpreferences.Handlers
type adminsettingsHandlers = adminsettings.Handlers
type publicaccountsHandlers = publicaccounts.Handlers
type mapsapiHandlers = mapsapi.Handlers
type sourcesapiHandlers = sourcesapi.Handlers
type statsapiHandlers = statsapi.Handlers
type syncapiHandlers = syncapi.Handlers
type uploadsapiHandlers = uploadsapi.Handlers
type workoutsapiHandlers = workoutsapi.Handlers

// Server composes feature handlers over one shared runtime and service lifetime.
type Server struct {
	*apicore.Server           `json:"-"`
	*adminaccountsHandlers    `json:"-"`
	*announcementsHandlers    `json:"-"`
	*adminosmHandlers         `json:"-"`
	*adminpreferencesHandlers `json:"-"`
	*adminsettingsHandlers    `json:"-"`
	*publicaccountsHandlers   `json:"-"`
	*mapsapiHandlers          `json:"-"`
	*sourcesapiHandlers       `json:"-"`
	*statsapiHandlers         `json:"-"`
	*syncapiHandlers          `json:"-"`
	*uploadsapiHandlers       `json:"-"`
	*workoutsapiHandlers      `json:"-"`
}

// NewServer wires handlers around an initialized runtime without copying it.
func NewServer(state *apicore.Server) *Server {
	return &Server{Server: state, adminaccountsHandlers: &adminaccounts.Handlers{Server: state},
		announcementsHandlers:    &announcements.Handlers{Server: state},
		adminosmHandlers:         &adminosm.Handlers{Server: state},
		adminpreferencesHandlers: &adminpreferences.Handlers{Server: state},
		adminsettingsHandlers:    &adminsettings.Handlers{Server: state},
		publicaccountsHandlers:   &publicaccounts.Handlers{Server: state},
		mapsapiHandlers:          &mapsapi.Handlers{Server: state},
		sourcesapiHandlers:       &sourcesapi.Handlers{Server: state},
		statsapiHandlers:         &statsapi.Handlers{Server: state},
		syncapiHandlers:          &syncapi.Handlers{Server: state},
		uploadsapiHandlers:       &uploadsapi.Handlers{Server: state},
		workoutsapiHandlers:      &workoutsapi.Handlers{Server: state}}
}

var _ generated.ServerInterface = (*Server)(nil)
