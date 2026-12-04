// workload는 SPIFFE Workload API로 받은 SVID로 mTLS를 하는 실습용 프로그램이다.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/spiffe/go-spiffe/v2/spiffeid"
	"github.com/spiffe/go-spiffe/v2/spiffetls/tlsconfig"
	"github.com/spiffe/go-spiffe/v2/svid/jwtsvid"
	"github.com/spiffe/go-spiffe/v2/workloadapi"
)

const usage = `usage:
  workload serve <allowed-spiffe-id>...   mTLS server on :9443, only listed IDs may connect
  workload call <url> <server-spiffe-id>  mTLS client, the server must present this ID
  workload poll <url> <server-spiffe-id>  one call per 5 seconds on a new connection
  workload watch                          print X.509-SVID updates
  workload jwt-serve <audience>           HTTP server on :9080, checks the JWT-SVID bearer token`

func main() {
	log.SetFlags(log.Ltime)
	if len(os.Args) < 2 {
		log.Fatal(usage)
	}
	if err := run(context.Background(), os.Args[1], os.Args[2:]); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, command string, args []string) error {
	switch {
	case command == "serve" && len(args) >= 1:
		return serve(ctx, args)
	case command == "call" && len(args) == 2:
		return call(ctx, args[0], args[1], false)
	case command == "poll" && len(args) == 2:
		return call(ctx, args[0], args[1], true)
	case command == "watch" && len(args) == 0:
		return workloadapi.WatchX509Context(ctx, svidPrinter{})
	case command == "jwt-serve" && len(args) == 1:
		return serveJWT(ctx, args[0])
	}
	return errors.New(usage)
}

// serve는 허용 목록에 있는 SPIFFE ID의 mTLS 연결만 받는다.
func serve(ctx context.Context, allowed []string) error {
	ids := make([]spiffeid.ID, 0, len(allowed))
	for _, value := range allowed {
		id, err := spiffeid.FromString(value)
		if err != nil {
			return err
		}
		ids = append(ids, id)
	}
	source, err := newSource(ctx)
	if err != nil {
		return err
	}
	defer source.Close()

	server := &http.Server{
		Addr:              ":9443",
		Handler:           http.HandlerFunc(hello),
		TLSConfig:         tlsconfig.MTLSServerConfig(source, source, tlsconfig.AuthorizeOneOf(ids...)),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("serve :9443 allow=%v", ids)
	return server.ListenAndServeTLS("", "")
}

func hello(w http.ResponseWriter, r *http.Request) {
	peer := r.TLS.PeerCertificates[0]
	log.Printf("accepted %s serial=%s", peer.URIs[0], shortSerial(peer.SerialNumber.Text(16)))
	fmt.Fprintf(w, "hello %s\n", peer.URIs[0])
}

// call은 서버 ID를 확인하며 요청하고, repeat이면 5초마다 새 연결로 되풀이한다.
func call(ctx context.Context, url, serverID string, repeat bool) error {
	id, err := spiffeid.FromString(serverID)
	if err != nil {
		return err
	}
	source, err := newSource(ctx)
	if err != nil {
		return err
	}
	defer source.Close()

	config := tlsconfig.MTLSClientConfig(source, source, tlsconfig.AuthorizeID(id))
	client := &http.Client{
		Timeout:   5 * time.Second,
		Transport: &http.Transport{TLSClientConfig: config, DisableKeepAlives: true},
	}
	for {
		err := get(client, url)
		if !repeat {
			return err
		}
		if err != nil {
			log.Print(err)
		}
		time.Sleep(5 * time.Second)
	}
}

func get(client *http.Client, url string) error {
	response, err := client.Get(url)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return err
	}
	server := response.TLS.PeerCertificates[0]
	log.Printf("%d server=%s serial=%s body=%q", response.StatusCode, server.URIs[0], shortSerial(server.SerialNumber.Text(16)), body)
	return nil
}

// serveJWT는 Authorization 헤더의 JWT-SVID를 audience까지 검증한다.
func serveJWT(ctx context.Context, audience string) error {
	source, err := workloadapi.NewJWTSource(ctx)
	if err != nil {
		return err
	}
	defer source.Close()

	handler := func(w http.ResponseWriter, r *http.Request) {
		token, found := bearer(r)
		if !found {
			http.Error(w, "no bearer token", http.StatusUnauthorized)
			return
		}
		svid, err := jwtsvid.ParseAndValidate(token, source, []string{audience})
		if err != nil {
			http.Error(w, err.Error(), http.StatusUnauthorized)
			return
		}
		fmt.Fprintf(w, "hello %s, expires in %s\n", svid.ID, time.Until(svid.Expiry).Round(time.Second))
	}
	server := &http.Server{Addr: ":9080", Handler: http.HandlerFunc(handler), ReadHeaderTimeout: 5 * time.Second}
	log.Printf("jwt-serve :9080 audience=%s", audience)
	return server.ListenAndServe()
}

func bearer(r *http.Request) (string, bool) {
	const prefix = "Bearer "
	header := r.Header.Get("Authorization")
	if len(header) <= len(prefix) || header[:len(prefix)] != prefix {
		return "", false
	}
	return header[len(prefix):], true
}

func newSource(ctx context.Context) (*workloadapi.X509Source, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return workloadapi.NewX509Source(ctx)
}

type svidPrinter struct{}

func (svidPrinter) OnX509ContextUpdate(update *workloadapi.X509Context) {
	certificate := update.DefaultSVID().Certificates[0]
	log.Printf("update id=%s serial=%s notAfter=%s", update.DefaultSVID().ID,
		shortSerial(certificate.SerialNumber.Text(16)), certificate.NotAfter.Format(time.TimeOnly))
}

func (svidPrinter) OnX509ContextWatchError(err error) {
	log.Printf("watch error: %v", err)
}

func shortSerial(serial string) string {
	return serial[:min(8, len(serial))]
}
