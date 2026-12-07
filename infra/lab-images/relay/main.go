// academy-relay (ADR 0186): joins its standard input and output to a port on the container's own
// loopback. The lab node runs it with `docker exec` for each connection of a session's preview, so
// the container needs no network and the server opens no port.
//
// `academy-relay listen 127.0.0.1:8088` is the other direction (ADR 0548): it listens on the loopback
// and carries every connection made to it over its standard input and output, in frames (listen.go),
// to the lab node, which answers them. The lab node keeps one per session that has the model bridge.
package main

import (
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"time"
)

func main() {
	if len(os.Args) == 3 && os.Args[1] == "listen" {
		if err := listen(os.Args[2], os.Stdin, os.Stdout); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: academy-relay <port> | academy-relay listen 127.0.0.1:<port>")
		os.Exit(2)
	}
	port, err := strconv.Atoi(os.Args[1])
	if err != nil || port < 1 || port > 65535 {
		fmt.Fprintln(os.Stderr, "not a port:", os.Args[1])
		os.Exit(2)
	}
	addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	// The server may still be starting: try for ten seconds.
	var conn net.Conn
	for i := 0; i < 50; i++ {
		if conn, err = net.Dial("tcp", addr); err == nil {
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "nothing answers on", addr)
		os.Exit(1)
	}
	done := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(conn, os.Stdin)
		if tcp, ok := conn.(*net.TCPConn); ok {
			_ = tcp.CloseWrite()
		}
		done <- struct{}{}
	}()
	go func() {
		_, _ = io.Copy(os.Stdout, conn)
		done <- struct{}{}
	}()
	<-done
	<-done
}
