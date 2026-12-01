package helmconfig

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
)

type CollectionReference struct {
	Reference
	DefaultsYAML   string `json:"defaultsYaml"`
	DefaultsSHA256 string `json:"defaultsSha256"`
	Policy         Policy `json:"policy"`
	SnapshotName   string `json:"snapshotName"`
}

type Release struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Version   int    `json:"version"`
	Info      struct {
		Status string `json:"status"`
	} `json:"info"`
	Config map[string]any `json:"config"`
	Chart  struct {
		Metadata struct {
			Version string `json:"version"`
		} `json:"metadata"`
		Values map[string]any `json:"values"`
		Files  []struct {
			Name string `json:"name"`
			Data []byte `json:"data"`
		} `json:"files"`
	} `json:"chart"`
}

func DecodeRelease(data []byte) (Release, error) {
	var secret struct {
		Data map[string][]byte `json:"data"`
	}
	var release Release
	if json.Unmarshal(data, &secret) != nil {
		return release, errors.New("invalid release storage")
	}
	payload, err := base64.StdEncoding.DecodeString(string(secret.Data["release"]))
	if err != nil {
		return release, errors.New("invalid release encoding")
	}
	if len(payload) > 2 && payload[0] == 0x1f && payload[1] == 0x8b {
		reader, err := gzip.NewReader(bytes.NewReader(payload))
		if err != nil {
			return release, errors.New("invalid release compression")
		}
		defer reader.Close()
		payload, err = io.ReadAll(io.LimitReader(reader, 16<<20+1))
		if err != nil || len(payload) > 16<<20 {
			return release, errors.New("release exceeds limit")
		}
	}
	if json.Unmarshal(payload, &release) != nil {
		return release, errors.New("invalid release record")
	}
	return release, nil
}

type Collector struct {
	Client             *http.Client
	BaseURL, TokenFile string
}

func InClusterCollector() (*Collector, error) {
	ca, err := os.ReadFile("/var/run/secrets/kubernetes.io/serviceaccount/ca.crt")
	if err != nil {
		return nil, errors.New("cluster trust unavailable")
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(ca) {
		return nil, errors.New("cluster trust invalid")
	}
	return &Collector{Client: &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}}}, BaseURL: "https://" + net.JoinHostPort(os.Getenv("KUBERNETES_SERVICE_HOST"), os.Getenv("KUBERNETES_SERVICE_PORT")), TokenFile: "/var/run/secrets/kubernetes.io/serviceaccount/token"}, nil
}

func (c *Collector) request(ctx context.Context, method, path string, body []byte) ([]byte, error) {
	token, err := os.ReadFile(c.TokenFile)
	if err != nil {
		return nil, errors.New("collector identity unavailable")
	}
	request, err := http.NewRequestWithContext(ctx, method, c.BaseURL+path, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("invalid collector request")
	}
	request.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
	if method == http.MethodPatch {
		request.Header.Set("Content-Type", "application/json-patch+json")
	}
	response, err := c.Client.Do(request)
	if err != nil {
		return nil, errors.New("cluster request unavailable")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Errorf("cluster request status %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 20<<20+1))
	if err != nil || len(data) > 20<<20 {
		return nil, errors.New("cluster response exceeds limit")
	}
	return data, nil
}

func (c *Collector) Collect(ctx context.Context, reference []byte) error {
	var ref CollectionReference
	if json.Unmarshal(reference, &ref) != nil || ref.Revision < 1 || ref.ReleaseName == "" || ref.Namespace == "" || ref.SnapshotName == "" || ref.Policy.Validate() != nil {
		return errors.New("reference unavailable")
	}
	root := "/api/v1/namespaces/" + url.PathEscape(ref.Namespace)
	name := fmt.Sprintf("sh.helm.release.v1.%s.v%d", ref.ReleaseName, ref.Revision)
	data, err := c.request(ctx, http.MethodGet, root+"/secrets/"+url.PathEscape(name), nil)
	if err != nil {
		return err
	}
	release, err := DecodeRelease(data)
	if err != nil {
		return err
	}
	if release.Info.Status != "deployed" || release.Name != ref.ReleaseName || release.Namespace != ref.Namespace || release.Version != ref.Revision || release.Chart.Metadata.Version != ref.ChartVersion {
		return errors.New("release is not the referenced deployed revision")
	}
	matched := false
	var source []byte
	for _, file := range release.Chart.Files {
		if file.Name == ReferenceFilename && fmt.Sprintf("%x", sha256.Sum256(file.Data)) == ref.DefaultsSHA256 && (ref.DefaultsYAML == "" || string(file.Data) == ref.DefaultsYAML) {
			matched = true
			source = file.Data
		}
	}
	if !matched {
		return errors.New("chart reference does not match deployed chart")
	}
	docs, err := ParseDocumentation(source)
	if err != nil {
		return errors.New("chart documentation unavailable")
	}
	snapshot := Build(ref.Reference, release.Chart.Values, release.Config, docs, ref.Policy)
	encoded, err := json.Marshal(snapshot)
	if err != nil || len(encoded) > MaxSnapshotBytes {
		return errors.New("snapshot exceeds limit")
	}
	// A stale collector must not overwrite a newer upgrade's snapshot.
	patch, _ := json.Marshal([]map[string]any{
		{"op": "test", "path": "/metadata/annotations/workouts-explorer.io~1helm-revision", "value": fmt.Sprint(ref.Revision)},
		{"op": "add", "path": "/data/snapshot.json", "value": string(encoded)},
	})
	_, err = c.request(ctx, http.MethodPatch, root+"/configmaps/"+url.PathEscape(ref.SnapshotName), patch)
	return err
}
