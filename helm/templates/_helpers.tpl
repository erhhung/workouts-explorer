{{- define "workouts.name" -}}workouts-explorer{{- end }}
{{- define "workouts.fullname" -}}{{ include "workouts.name" . }}{{- end }}
{{- define "workouts.labels" -}}
app.kubernetes.io/name: {{ include "workouts.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}
{{- define "workouts.image" -}}
{{- $root := index . 0 -}}{{- $name := index . 1 -}}
{{- if $root.Values.image.registry }}{{ $root.Values.image.registry }}/{{ end }}{{ $name }}:{{ required "image.tag is required" $root.Values.image.tag }}{{- with index ($root.Values.image.digests | default dict) $name }}@{{ . }}{{ end }}
{{- end }}
{{- define "workouts.autoSyncInterval" -}}
{{- $value := .Values.worker.autoSyncInterval -}}
{{- if regexMatch "^[0-9]+d$" $value -}}
{{- $days := int (trimSuffix "d" $value) -}}
{{- if or (lt $days 1) (gt $days 7) -}}{{- fail "worker.autoSyncInterval day values must be 1d through 7d" -}}{{- end -}}
{{- printf "%dh" (mul $days 24) -}}
{{- else -}}{{- $value -}}{{- end -}}
{{- end }}
{{- define "workouts.scratch.claimName" -}}
{{- .Values.persistence.scratchStorage.existingClaim | default (printf "%s-scratch-storage" (include "workouts.fullname" .)) -}}
{{- end }}
