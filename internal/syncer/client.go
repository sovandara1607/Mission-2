package syncer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"mission2-filesync/internal/storage"
)

// NodeEndpoint configures connectivity to one storage server.
type NodeEndpoint struct {
	ID          string
	Name        string
	Role        string
	InternalURL string
	PublicURL   string
}

// Client calls storage node HTTP endpoints.
type Client struct {
	httpClient    *http.Client
	internalToken string
}

func NewClient() *Client {
	return NewClientWithToken("")
}

func NewClientWithToken(token string) *Client {
	return &Client{
		httpClient:    &http.Client{Timeout: 30 * time.Second},
		internalToken: token,
	}
}

func (c *Client) do(req *http.Request) (*http.Response, error) {
	if c.internalToken != "" {
		req.Header.Set("X-Internal-Token", c.internalToken)
	}
	return c.httpClient.Do(req)
}

func (c *Client) Health(ctx context.Context, baseURL string) (storage.HealthResponse, error) {
	var out storage.HealthResponse
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(baseURL, "/")+"/health", nil)
	if err != nil {
		return out, err
	}
	res, err := c.do(req)
	if err != nil {
		return out, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return out, readHTTPError(res)
	}
	err = json.NewDecoder(res.Body).Decode(&out)
	return out, err
}

func (c *Client) Tree(ctx context.Context, baseURL string) (storage.TreeResponse, error) {
	var out storage.TreeResponse
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(baseURL, "/")+"/storage/tree", nil)
	if err != nil {
		return out, err
	}
	res, err := c.do(req)
	if err != nil {
		return out, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return out, readHTTPError(res)
	}
	err = json.NewDecoder(res.Body).Decode(&out)
	return out, err
}

func (c *Client) CreateFolder(ctx context.Context, baseURL, relPath string) error {
	payload, _ := json.Marshal(map[string]string{"path": relPath})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(baseURL, "/")+"/storage/folders", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return readHTTPError(res)
	}
	return nil
}

func (c *Client) DeleteFolder(ctx context.Context, baseURL, relPath string, force bool) error {
	u := fmt.Sprintf("%s/storage/folders?path=%s&force=%t", strings.TrimRight(baseURL, "/"), url.QueryEscape(relPath), force)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, u, nil)
	if err != nil {
		return err
	}
	res, err := c.do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return readHTTPError(res)
	}
	return nil
}

func (c *Client) PutFile(ctx context.Context, baseURL, relPath string, data []byte) (storage.UploadResponse, error) {
	var out storage.UploadResponse
	u := fmt.Sprintf("%s/storage/files?path=%s", strings.TrimRight(baseURL, "/"), url.QueryEscape(relPath))
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, u, bytes.NewReader(data))
	if err != nil {
		return out, err
	}
	res, err := c.do(req)
	if err != nil {
		return out, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return out, readHTTPError(res)
	}
	err = json.NewDecoder(res.Body).Decode(&out)
	return out, err
}

func (c *Client) DeleteFile(ctx context.Context, baseURL, relPath string, force bool) (map[string]any, error) {
	u := fmt.Sprintf("%s/storage/files?path=%s&force=%t", strings.TrimRight(baseURL, "/"), url.QueryEscape(relPath), force)
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, u, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return nil, readHTTPError(res)
	}
	var out map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return out, nil
}

func (c *Client) DownloadFile(ctx context.Context, baseURL, relPath string) ([]byte, error) {
	u := strings.TrimRight(baseURL, "/") + "/storage/files/" + storage.EscapeRelPath(relPath)
	return c.getBytes(ctx, u)
}

func (c *Client) DownloadVersion(ctx context.Context, baseURL, versionPath string) ([]byte, error) {
	u := strings.TrimRight(baseURL, "/") + "/storage/versions/" + storage.EscapeRelPath(versionPath)
	return c.getBytes(ctx, u)
}

func (c *Client) getBytes(ctx context.Context, rawURL string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return nil, readHTTPError(res)
	}
	return io.ReadAll(res.Body)
}

func readHTTPError(res *http.Response) error {
	body, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	return fmt.Errorf("storage node HTTP %d: %s", res.StatusCode, strings.TrimSpace(string(body)))
}
