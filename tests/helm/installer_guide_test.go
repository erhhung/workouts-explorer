package helm_test

import (
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"unicode"
)

func TestHelmGuideExcludesDeploymentHistory(t *testing.T) {
	patterns := []string{
		`(?i)\bdev-\d{8}\b`,
		`(?i)\bfolded-\d+\b`,
		`(?i)\bhelm revision\s+\d+\b`,
		`(?i)\bhistorical checkpoint\b`,
		`(?i)\bdeployment-status correction\b`,
		`(?i)\bM\d+\s+(?:acceptance|closeout)\b`,
		`(?i)\b(?:frozen-corpus|old-contract|undeployed|squash verification)\b`,
		`(?i)\b(?:production|deployment|rollout) receipts?\b`,
	}
	for _, file := range []string{"README.md", "README.md.gotmpl", "values.yaml"} {
		raw, err := os.ReadFile(chartPath(file))
		if err != nil {
			t.Fatal(err)
		}
		for _, pattern := range patterns {
			if match := regexp.MustCompile(pattern).Find(raw); match != nil {
				t.Errorf("%s contains deployment-history text %q; put it in development progress or ignored internal docs", file, match)
			}
		}
	}
}

func TestHelmInstallerGuideStructureAndReadability(t *testing.T) {
	raw, err := os.ReadFile(chartPath("README.md"))
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	for _, section := range []string{
		"## Before You Start", "## 1. Prepare Your Values", "## 2. Create The Required Secrets",
		"## 3. Configure HTTPS Access", "## 4. Install And Check The Application", "## 5. Add Map Regions", "### Users",
	} {
		if !strings.Contains(text, "\n"+section+"\n") {
			t.Errorf("installer guide is missing %q", section)
		}
	}
	inCode := false
	paragraph := []string{}
	checkParagraph := func() {
		if words := len(strings.Fields(strings.Join(paragraph, " "))); words > 80 {
			t.Errorf("installer prose paragraph has %d words; shorten it or link to a technical reference: %s", words, paragraph[0])
		}
		paragraph = nil
	}
	for _, line := range strings.Split(text, "\n") {
		if strings.HasPrefix(line, "```") {
			checkParagraph()
			inCode = !inCode
			continue
		}
		if inCode {
			continue
		}
		if strings.HasPrefix(line, "#") {
			checkParagraph()
			for _, word := range strings.Fields(strings.TrimLeft(line, "# ")) {
				if initial := []rune(word)[0]; unicode.IsLower(initial) {
					t.Errorf("heading is not Title Case: %s", line)
				}
			}
			continue
		}
		if line == "" || strings.HasPrefix(line, "|") || strings.HasPrefix(line, "---") {
			checkParagraph()
			continue
		}
		if strings.HasPrefix(line, "- ") {
			checkParagraph()
		}
		paragraph = append(paragraph, line)
	}
	checkParagraph()
	if inCode {
		t.Fatal("installer guide has an unclosed code block")
	}
}

func TestHelmGuideLinksAndGenericExamples(t *testing.T) {
	raw, err := os.ReadFile(chartPath("README.md"))
	if err != nil {
		t.Fatal(err)
	}
	for _, match := range regexp.MustCompile(`\]\(([^\s)]+)\)`).FindAllStringSubmatch(string(raw), -1) {
		link := match[1]
		if strings.HasPrefix(link, "#") || strings.Contains(link, "://") {
			continue
		}
		path, _, _ := strings.Cut(link, "#")
		if _, err := os.Stat(filepath.Join(chartDir, path)); err != nil {
			t.Errorf("installer guide link %q has no target: %v", link, err)
		}
	}
	for _, address := range regexp.MustCompile("https?://[^\\s`<>\"')]+").FindAllString(string(raw), -1) {
		parsed, err := url.Parse(address)
		if err != nil {
			t.Errorf("invalid installer URL %q", address)
			continue
		}
		host := parsed.Hostname()
		generic := host == "localhost" || host == "example.com" || strings.HasSuffix(host, ".example.com") || strings.HasSuffix(host, ".example.invalid")
		public := host == "img.shields.io" || host == "github.com" || host == "api.maptiler.com" || host == "www.maptiler.com" || host == "www.openstreetmap.org"
		if !generic && !public {
			t.Errorf("installer guide URL %q is not a generic example or recognized public reference", address)
		}
	}
}
