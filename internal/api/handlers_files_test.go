package api

import (
	"strings"
	"testing"
)

func TestDetectContentTypeAllExtensions(t *testing.T) {
	cases := []struct {
		name     string
		headerCT string
		data     []byte
		wantPref string
	}{
		{"photo.png", "", []byte{0x89, 0x50, 0x4e, 0x47}, "image/png"},
		{"vector.svg", "", []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`), "image/svg+xml"},
		{"clip.mp4", "", []byte{0x00, 0x00, 0x00, 0x18}, "video/mp4"},
		{"song.mp3", "", []byte("ID3"), "audio/mpeg"},
		{"sheet.csv", "", []byte("a,b,c\n1,2,3\n"), "text/csv"},
		{"doc.pdf", "", []byte("%PDF-1.7"), "application/pdf"},
		{"report.docx", "", []byte("PK\x03\x04"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
		{"Makefile", "", []byte("build:\n\tgo build ./...\n"), "text/plain"},
		{"custom.cs495ext", "application/octet-stream", []byte("hello custom text"), "text/plain"},
		{"firmware.bin", "", []byte{0x00, 0x01, 0xff, 0xfe, 0x00}, "application/octet-stream"},
	}

	for _, tc := range cases {
		got := detectContentType(tc.name, tc.headerCT, tc.data)
		if !strings.HasPrefix(got, tc.wantPref) {
			t.Fatalf("detectContentType(%q, %q) = %q, want prefix %q", tc.name, tc.headerCT, got, tc.wantPref)
		}
	}
}
