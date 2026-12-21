package config

import "testing"

func TestFileUploadRetriesConfiguration(t *testing.T) {
	t.Setenv("API_DATABASE_URL", "postgresql://api.invalid/workouts")
	setAccountLifecycleConfig(t)
	t.Setenv("FILE_UPLOAD_MAX_RETRIES_PER_FILE", "")
	cfg, err := LoadAPI()
	if err != nil || cfg.FileUploadSettings().MaxRetriesPerFile != 1 || (API{}).FileUploadSettings() != cfg.FileUploadSettings() {
		t.Fatal("network retry default", cfg.FileUploadSettings(), err)
	}
	for _, setting := range []struct {
		value string
		want  int
	}{{"0", 0}, {"2", 2}, {"10", 10}} {
		t.Setenv("FILE_UPLOAD_MAX_RETRIES_PER_FILE", setting.value)
		cfg, err = LoadAPI()
		if err != nil || cfg.FileUploadSettings().MaxRetriesPerFile != setting.want {
			t.Fatal("explicit network retry setting", setting.value, cfg.FileUploadSettings(), err)
		}
	}
	for _, value := range []string{"-1", "11", "1.5", "many"} {
		t.Setenv("FILE_UPLOAD_MAX_RETRIES_PER_FILE", value)
		if _, err := LoadAPI(); err == nil {
			t.Fatal("invalid retry setting accepted", value)
		}
	}
}
