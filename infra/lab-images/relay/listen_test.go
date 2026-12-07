package main

import (
	"bufio"
	"encoding/binary"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

// node is the lab node's side of the channel in a test: it writes to the relay's input and reads its output.
type node struct {
	t   *testing.T
	in  *io.PipeWriter
	out *bufio.Reader
}

func start(t *testing.T) (*node, string, chan error) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- serve(ln, inR, outW); outW.Close() }()
	n := &node{t: t, in: inW, out: bufio.NewReader(outR)}
	if kind, id, payload := n.read(); kind != frameHello || id != 0 || string(payload) != hello {
		t.Fatalf("first frame %d %d %q, wanted HELLO", kind, id, payload)
	}
	return n, ln.Addr().String(), done
}

func (n *node) read() (byte, uint32, []byte) {
	n.t.Helper()
	type frame struct {
		kind    byte
		id      uint32
		payload []byte
		err     error
	}
	got := make(chan frame, 1)
	go func() {
		k, id, p, err := readFrame(n.out)
		got <- frame{k, id, p, err}
	}()
	select {
	case f := <-got:
		if f.err != nil {
			n.t.Fatalf("reading a frame: %v", f.err)
		}
		return f.kind, f.id, f.payload
	case <-time.After(5 * time.Second):
		n.t.Fatal("no frame from the relay")
	}
	return 0, 0, nil
}

func (n *node) write(kind byte, id uint32, payload string) {
	n.t.Helper()
	frame := make([]byte, frameHeader+len(payload))
	frame[0] = kind
	binary.BigEndian.PutUint32(frame[1:5], id)
	binary.BigEndian.PutUint32(frame[5:9], uint32(len(payload)))
	copy(frame[frameHeader:], payload)
	if _, err := n.in.Write(frame); err != nil {
		n.t.Fatal(err)
	}
}

func (n *node) expect(kind byte, id uint32, payload string) {
	n.t.Helper()
	k, i, p := n.read()
	if k != kind || i != id || string(p) != payload {
		n.t.Fatalf("frame %d %d %q, wanted %d %d %q", k, i, p, kind, id, payload)
	}
}

func dial(t *testing.T, addr string) net.Conn {
	t.Helper()
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	_ = c.SetDeadline(time.Now().Add(5 * time.Second))
	return c
}

func TestRequestAndAnswer(t *testing.T) {
	n, addr, _ := start(t)
	c := dial(t, addr)
	n.expect(frameOpen, 1, "")
	if _, err := c.Write([]byte("GET /v1/models HTTP/1.1\r\n\r\n")); err != nil {
		t.Fatal(err)
	}
	n.expect(frameData, 1, "GET /v1/models HTTP/1.1\r\n\r\n")
	n.write(frameData, 1, "HTTP/1.1 200 OK\r\n")
	n.write(frameData, 1, "\r\nhi")
	n.write(frameEnd, 1, "")
	got, err := io.ReadAll(c)
	if err != nil || string(got) != "HTTP/1.1 200 OK\r\n\r\nhi" {
		t.Fatalf("client got %q (%v)", got, err)
	}
}

func TestClientClosesItsHalf(t *testing.T) {
	n, addr, _ := start(t)
	c := dial(t, addr)
	n.expect(frameOpen, 1, "")
	_, _ = c.Write([]byte("body"))
	_ = c.(*net.TCPConn).CloseWrite()
	n.expect(frameData, 1, "body")
	n.expect(frameEnd, 1, "")
	// The answer still comes after the client's END.
	n.write(frameData, 1, "answer")
	n.write(frameEnd, 1, "")
	if got, _ := io.ReadAll(c); string(got) != "answer" {
		t.Fatalf("client got %q", got)
	}
}

func TestStreamsApart(t *testing.T) {
	n, addr, _ := start(t)
	a := dial(t, addr)
	n.expect(frameOpen, 1, "")
	b := dial(t, addr)
	n.expect(frameOpen, 2, "")
	n.write(frameData, 2, "to b")
	n.write(frameData, 1, "to a")
	n.write(frameEnd, 2, "")
	n.write(frameEnd, 1, "")
	if got, _ := io.ReadAll(a); string(got) != "to a" {
		t.Fatalf("a got %q", got)
	}
	if got, _ := io.ReadAll(b); string(got) != "to b" {
		t.Fatalf("b got %q", got)
	}
}

func TestNodeResets(t *testing.T) {
	n, addr, _ := start(t)
	c := dial(t, addr)
	n.expect(frameOpen, 1, "")
	n.write(frameReset, 1, "")
	if got, _ := io.ReadAll(c); len(got) != 0 {
		t.Fatalf("client got %q after RESET", got)
	}
	// Frames for a stream that is gone are dropped; the relay goes on.
	n.write(frameData, 1, "late")
	dial(t, addr)
	n.expect(frameOpen, 2, "")
}

func TestClientGoneIsReset(t *testing.T) {
	n, addr, _ := start(t)
	c := dial(t, addr)
	n.expect(frameOpen, 1, "")
	_ = c.(*net.TCPConn).SetLinger(0)
	c.Close()
	n.expect(frameReset, 1, "")
}

func TestTooManyConnections(t *testing.T) {
	old := maxStreams
	maxStreams = 1
	defer func() { maxStreams = old }()
	n, addr, _ := start(t)
	dial(t, addr)
	n.expect(frameOpen, 1, "")
	c := dial(t, addr)
	if got, err := io.ReadAll(c); len(got) != 0 || err != nil {
		t.Fatalf("a connection past the limit got %q (%v)", got, err)
	}
}

func TestInputEndsTheRelay(t *testing.T) {
	n, addr, done := start(t)
	c := dial(t, addr)
	n.expect(frameOpen, 1, "")
	n.in.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("serve ended with %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the relay went on without its input")
	}
	if got, _ := io.ReadAll(c); len(got) != 0 {
		t.Fatalf("client got %q", got)
	}
	if _, err := net.Dial("tcp", addr); err == nil {
		t.Fatal("the relay still listens")
	}
}

func TestBrokenFramesEndTheRelay(t *testing.T) {
	for name, frame := range map[string]func(n *node){
		"too long":     func(n *node) { n.write(frameData, 1, strings.Repeat("x", maxPayload+1)) },
		"unknown type": func(n *node) { n.write(9, 1, "") },
	} {
		t.Run(name, func(t *testing.T) {
			n, _, done := start(t)
			go frame(n)
			select {
			case err := <-done:
				if err == nil {
					t.Fatal("serve ended without an error")
				}
			case <-time.After(5 * time.Second):
				t.Fatal("the relay went on after a broken frame")
			}
		})
	}
}

func TestListenOnlyOnTheLoopback(t *testing.T) {
	for _, addr := range []string{"0.0.0.0:8088", "10.0.0.1:8088", "lab:8088", "8088"} {
		if err := listen(addr, strings.NewReader(""), io.Discard); err == nil {
			t.Fatalf("listen took %s", addr)
		}
	}
}
