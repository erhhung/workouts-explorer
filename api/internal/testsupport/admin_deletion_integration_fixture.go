package testsupport

type HttpResult struct {
	Code int    `json:"-"`
	Body []byte `json:"-"`
}
