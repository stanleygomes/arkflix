package admin

import (
	"testing"

	"github.com/stanleygomes/arkflix/server/internal/store"
)

func TestCastDirectDecision(t *testing.T) {
	v := func(codec, pix string, level, w, h int) store.Stream {
		return store.Stream{Type: "video", Codec: codec, PixFmt: pix, Level: level, Width: w, Height: h}
	}
	au := func(codec string, ch int) store.Stream {
		return store.Stream{Type: "audio", Codec: codec, Channels: ch}
	}
	cases := []struct {
		name      string
		container string
		v, a      store.Stream
		want      bool
	}{
		{"mp4 h264 aac estéreo", "mov,mp4,m4a,3gp,3g2,mj2", v("h264", "yuv420p", 32, 1728, 720), au("aac", 2), true},
		{"mp4 h264 mp3 mono", "mp4", v("h264", "yuv420p", 40, 1280, 720), au("mp3", 1), true},
		{"wall-e: aac 5.1", "mov,mp4,m4a,3gp,3g2,mj2", v("h264", "yuv420p", 32, 1728, 720), au("aac", 6), false},
		{"aac 5.1 (dumbo)", "mp4", v("h264", "yuv420p", 41, 1920, 1080), au("aac", 6), false},
		{"ac3 estéreo", "mp4", v("h264", "yuv420p", 40, 1280, 720), au("ac3", 2), false},
		{"nível 4.2", "mp4", v("h264", "yuv420p", 42, 1920, 1080), au("aac", 2), false},
		{"hevc", "mp4", v("hevc", "yuv420p", 40, 1920, 1080), au("aac", 2), false},
		{"10 bits", "mp4", v("h264", "yuv420p10le", 40, 1920, 1080), au("aac", 2), false},
		{"4k", "mp4", v("h264", "yuv420p", 41, 3840, 2160), au("aac", 2), false},
		{"mkv", "matroska,webm", v("h264", "yuv420p", 40, 1920, 1080), au("aac", 2), false},
	}
	for _, c := range cases {
		it := &store.Item{Container: c.container, Streams: []store.Stream{c.v, c.a}}
		if got := castDirect(it); got != c.want {
			t.Errorf("%s: direto=%v, esperado %v", c.name, got, c.want)
		}
	}
}
