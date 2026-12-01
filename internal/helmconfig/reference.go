package helmconfig

import (
	"bytes"
	"errors"
	"io"
	"strings"

	"github.com/oasdiff/yaml3"
)

const ReferenceFilename = "files/default-values.yaml"
const PolicyFilename = "files/redaction-policy.yaml"

func LoadPolicy(data []byte) (Policy, error) {
	var policy Policy
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	if err := decoder.Decode(&policy); err != nil {
		return policy, err
	}
	if err := policy.Validate(); err != nil {
		return policy, err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return policy, errors.New("redaction policy must contain one YAML document")
	}
	return policy, nil
}

func (policy Policy) Validate() error {
	if policy.RedactedKeyPaths == nil {
		return errors.New("redaction policy requires a redactedKeyPaths list")
	}
	for _, path := range policy.RedactedKeyPaths {
		if strings.TrimSpace(path) == "" {
			return errors.New("redaction key paths must not be empty")
		}
	}
	return nil
}
