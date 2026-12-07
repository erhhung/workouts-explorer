package testsupport

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"testing"

	"golang.org/x/crypto/argon2"
)

func AdminPasswordLegacyHash(password string) string {
	// Sixteen bytes, and deliberately below the current Argon2 work profile.
	salt := []byte("0123456789abcdef")
	key := argon2.IDKey([]byte(password), salt, 1, 8192, 1, 32)
	return fmt.Sprintf("$argon2id$v=19$m=8192,t=1,p=1$%s$%s", base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

func AdminPasswordSigninBody(t *testing.T, username, password string) string {
	t.Helper()
	value, err := json.Marshal(map[string]string{"username": username, "password": password})
	if err != nil {
		t.Fatal(err)
	}
	return string(value)
}
