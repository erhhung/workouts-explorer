package coverage

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestDecodedPolicyCachePreservesEligibilityAndStaysBounded(t *testing.T) {
	for _, version := range []PathPolicyVersion{ExperimentalPathPolicyV82, ExperimentalPathPolicyV83, ExperimentalPathPolicyV84, ExperimentalPathPolicyV85} {
		for _, mode := range []MovementMode{MovementFoot, MovementBicycle, MovementSharedPublic} {
			plain := pathPolicyForVersion(mode, version)
			cached := plain.withDecodedTags()
			for i := 0; i < 700; i++ {
				raw := json.RawMessage(fmt.Sprintf(`{"name":"public fixture %d","access":"private","foot":"yes","service":"driveway"}`, i))
				for _, highway := range []string{"residential", "service", "footway", "path", "steps", "motorway"} {
					if plain.eligible(highway, raw) != cached.eligible(highway, raw) || plain.transitionEligible(highway, raw) != cached.transitionEligible(highway, raw) {
						t.Fatal("cache changed access or transition policy")
					}
				}
				a, b := plain.directions(raw, true, false)
				c, d := cached.directions(raw, true, false)
				if a != c || b != d {
					t.Fatal("cache changed direction policy")
				}
			}
			if len(cached.decoder.values) > 512 || cached.decoder.bytes > 1<<20 {
				t.Fatal("optional decoded-tag cache exceeded its budget")
			}
			if plain.withDecodedTags().decoder == cached.decoder {
				t.Fatal("decoded tags crossed matching windows")
			}
		}
	}
}
