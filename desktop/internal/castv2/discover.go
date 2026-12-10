package castv2

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/grandcat/zeroconf"
)

// Device é um Chromecast achado na rede.
type Device struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Host string `json:"host"`
	Port int    `json:"port"`
}

// Discover procura Chromecasts por mDNS (_googlecast._tcp) por até d.
func Discover(ctx context.Context, d time.Duration) ([]Device, error) {
	res, err := zeroconf.NewResolver(nil)
	if err != nil {
		return nil, err
	}
	entries := make(chan *zeroconf.ServiceEntry)
	ctx, cancel := context.WithTimeout(ctx, d)
	defer cancel()
	seen := map[string]Device{}
	done := make(chan struct{})
	go func() {
		defer close(done)
		for e := range entries {
			if dev, ok := fromEntry(e); ok {
				seen[dev.ID] = dev
			}
		}
	}()
	if err := res.Browse(ctx, "_googlecast._tcp", "local.", entries); err != nil {
		return nil, err
	}
	<-ctx.Done()
	<-done
	out := make([]Device, 0, len(seen))
	for _, v := range seen {
		out = append(out, v)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func fromEntry(e *zeroconf.ServiceEntry) (Device, bool) {
	txt := map[string]string{}
	for _, t := range e.Text {
		if k, v, ok := strings.Cut(t, "="); ok {
			txt[k] = v
		}
	}
	host := ""
	switch {
	case len(e.AddrIPv4) > 0:
		host = e.AddrIPv4[0].String()
	case len(e.AddrIPv6) > 0:
		host = e.AddrIPv6[0].String()
	default:
		return Device{}, false
	}
	name := txt["fn"]
	if name == "" {
		name = e.Instance
	}
	id := txt["id"]
	if id == "" {
		id = host
	}
	return Device{ID: id, Name: name, Host: host, Port: e.Port}, true
}
