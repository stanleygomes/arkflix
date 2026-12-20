package youtube

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// ErrAuth: o Google recusou o login guardado; só conectar de novo resolve.
var ErrAuth = errors.New("o YouTube recusou o login: conecte a conta de novo")

const (
	scope   = "https://www.googleapis.com/auth/youtube"
	maxBody = 8 << 20
)

// endpoints do Google (os testes trocam por um servidor de mentira).
type endpoints struct{ auth, token, api, rss string }

var google = endpoints{
	auth:  "https://accounts.google.com/o/oauth2/v2/auth",
	token: "https://oauth2.googleapis.com/token",
	api:   "https://www.googleapis.com/youtube/v3",
	rss:   "https://www.youtube.com/feeds/videos.xml",
}

var (
	videoID  = regexp.MustCompile(`^[\w-]{11}$`)
	videoURL = regexp.MustCompile(`(?:youtube\.com/(?:watch\?(?:\S*&)?v=|shorts/|live/|embed/)|youtu\.be/)([\w-]{11})(?:[^\w-]|$)`)
	duration = regexp.MustCompile(`^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$`)
)

// VideoID aceita o link (watch, youtu.be, shorts, live) ou o id puro; "" se não achou.
func VideoID(raw string) string {
	raw = strings.TrimSpace(raw)
	if videoID.MatchString(raw) {
		return raw
	}
	if m := videoURL.FindStringSubmatch(raw); m != nil {
		return m[1]
	}
	return ""
}

// seconds lê a duração ISO 8601: PT1H2M3S = 3723.
func seconds(iso string) int {
	m := duration.FindStringSubmatch(iso)
	if m == nil {
		return 0
	}
	total := 0
	for i, unit := range []int{86400, 3600, 60, 1} {
		n, _ := strconv.Atoi(m[i+1])
		total += n * unit
	}
	return total
}

type grant struct {
	Access         string `json:"access_token"`
	ExpiresIn      int    `json:"expires_in"`
	Refresh        string `json:"refresh_token"`
	RefreshExpires int    `json:"refresh_token_expires_in"`
	Error          string `json:"error"`
}

// grant troca um code ou um refresh token por um access token.
func (s *Service) grant(ctx context.Context, form url.Values) (grant, error) {
	form.Set("client_id", s.clientID)
	form.Set("client_secret", s.clientSecret)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.to.token, strings.NewReader(form.Encode()))
	if err != nil {
		return grant{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	status, body, err := s.send(req)
	if err != nil {
		return grant{}, err
	}
	var g grant
	if err := json.Unmarshal(body, &g); err != nil && status == http.StatusOK {
		return grant{}, fmt.Errorf("login do Google: resposta inválida: %w", err)
	}
	switch {
	case status == http.StatusOK && g.Access != "":
		return g, nil
	case g.Error == "invalid_grant":
		return grant{}, ErrAuth
	}
	return grant{}, fmt.Errorf("login do Google: HTTP %d %s", status, g.Error)
}

func (s *Service) send(req *http.Request) (int, []byte, error) {
	resp, err := s.http.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	return resp.StatusCode, body, err
}

// call chama a API do YouTube com o login da conta.
func (s *Service) call(ctx context.Context, userID, method, path string, q url.Values, in, out any) error {
	token, err := s.access(ctx, userID)
	if err != nil {
		return err
	}
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.to.api+"/"+path+"?"+q.Encode(), body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	status, raw, err := s.send(req)
	if err != nil {
		return err
	}
	if status == http.StatusUnauthorized {
		s.forget(userID)
		return ErrAuth
	}
	if status >= 300 {
		var e struct {
			Error struct{ Message string }
		}
		json.Unmarshal(raw, &e)
		return fmt.Errorf("YouTube %s: HTTP %d %s", path, status, e.Error.Message)
	}
	if out == nil || len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, out)
}

// snippet junta os campos que interessam dos vários recursos da API.
type snippet struct {
	Title       string `json:"title"`
	PublishedAt string `json:"publishedAt"`
	Owner       string `json:"videoOwnerChannelTitle"`
	ResourceID  struct {
		ChannelID string `json:"channelId"`
		VideoID   string `json:"videoId"`
	} `json:"resourceId"`
}

type resource struct {
	ID      string  `json:"id"`
	Snippet snippet `json:"snippet"`
	Details struct {
		Duration string `json:"duration"`
	} `json:"contentDetails"`
	Statistics struct {
		Views string `json:"viewCount"`
	} `json:"statistics"`
}

// pages lê até max páginas de 50.
func (s *Service) pages(ctx context.Context, userID, path string, q url.Values, max int) ([]resource, error) {
	q.Set("maxResults", "50")
	var out []resource
	for range max {
		var page struct {
			Items []resource `json:"items"`
			Next  string     `json:"nextPageToken"`
		}
		if err := s.call(ctx, userID, http.MethodGet, path, q, nil, &page); err != nil {
			return nil, err
		}
		out = append(out, page.Items...)
		if page.Next == "" {
			break
		}
		q.Set("pageToken", page.Next)
	}
	return out, nil
}

// ---------- RSS do canal (sem login e sem cota; traz os 15 últimos) ----------

type feed struct {
	Entries []struct {
		ID    string `xml:"http://www.youtube.com/xml/schemas/2015 videoId"`
		Title string `xml:"title"`
		Links []struct {
			Href string `xml:"href,attr"`
		} `xml:"link"`
		Published string `xml:"published"`
		Group     struct {
			Description string `xml:"description"`
			Community   struct {
				Statistics struct {
					Views int64 `xml:"views,attr"`
				} `xml:"statistics"`
			} `xml:"community"`
		} `xml:"http://search.yahoo.com/mrss/ group"`
	} `xml:"entry"`
}

func parseFeed(raw []byte, channelID string) ([]Video, error) {
	var f feed
	if err := xml.Unmarshal(raw, &f); err != nil {
		return nil, fmt.Errorf("RSS inválido: %w", err)
	}
	var out []Video
	for _, e := range f.Entries {
		at, err := time.Parse(time.RFC3339, e.Published)
		if err != nil || !videoID.MatchString(e.ID) {
			continue
		}
		v := Video{ID: e.ID, ChannelID: channelID, Title: e.Title, PublishedAt: stamp(at), Views: e.Group.Community.Statistics.Views}
		if desc := []rune(e.Group.Description); len(desc) > 2000 {
			v.Description = string(desc[:2000])
		} else {
			v.Description = string(desc)
		}
		for _, l := range e.Links {
			v.Short = v.Short || strings.Contains(l.Href, "/shorts/")
		}
		out = append(out, v)
	}
	return out, nil
}

// feed lê o RSS de um canal; o YouTube falha à toa de vez em quando, então tenta 2 vezes.
func (s *Service) feed(ctx context.Context, channelID string) ([]Video, error) {
	var last error
	for try := range 2 {
		if try > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(s.retry):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.to.rss+"?channel_id="+url.QueryEscape(channelID), nil)
		if err != nil {
			return nil, err
		}
		status, raw, err := s.send(req)
		switch {
		case err != nil:
			last = err
		case status != http.StatusOK:
			last = fmt.Errorf("RSS: HTTP %d", status)
		default:
			return parseFeed(raw, channelID)
		}
	}
	return nil, last
}
