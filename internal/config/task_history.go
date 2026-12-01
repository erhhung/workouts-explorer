package config

type TaskHistory struct {
	MaxVisible int
	MaxAgeDays int
}

func (c API) TaskHistorySettings() TaskHistory {
	if c.TaskHistory == nil {
		return TaskHistory{MaxVisible: 1000, MaxAgeDays: 180}
	}
	return *c.TaskHistory
}
