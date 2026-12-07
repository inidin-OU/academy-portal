package main

// `academy-relay listen <address>` (ADR 0548): connections made to a port on the container's loopback
// go out over standard output and come back over standard input, all of them through one channel,
// the `docker exec` the lab node keeps for the session. The container keeps --network=none.
//
// Frames, the same in both directions:
//
//	type (1 byte) | stream (uint32, big endian) | length (uint32, big endian) | payload (length bytes)
//
//	0 HELLO  relay → node, stream 0: the relay listens; payload "academy-relay/1".
//	1 OPEN   relay → node: a new connection; no payload. Streams count up from 1 and are not reused.
//	2 DATA   both ways: bytes of the connection, 1 to 65536 of them.
//	3 END    relay → node: the client sent all it will send (it closed its writing half).
//	         node → relay: the answer is complete; the relay writes what it holds, then closes.
//	4 RESET  both ways: the connection is gone; the other side drops it at once.
//
// A frame of another type or longer than 65536 bytes is a broken channel: the relay ends. So does it
// when its standard input ends. It takes at most 64 connections at once (more are closed at once) and
// holds at most 4 MiB for a client that doesn't read (more: RESET).

import (
	"bufio"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"sync"
	"time"
)

const (
	frameHello byte = 0
	frameOpen  byte = 1
	frameData  byte = 2
	frameEnd   byte = 3
	frameReset byte = 4

	frameHeader     = 9
	maxPayload      = 64 * 1024
	maxPendingBytes = 4 * 1024 * 1024
	hello           = "academy-relay/1"
)

// Connections at once; a variable for the tests.
var maxStreams = 64

// listen takes only an address on the loopback: nothing outside the container could reach it anyway,
// and the relay never offers more than the container's own processes need.
func listen(addr string, in io.Reader, out io.Writer) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("not an address: %s", addr)
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		return fmt.Errorf("listens only on the loopback, not on %s", host)
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	return serve(ln, in, out)
}

type relay struct {
	ln      net.Listener
	wmu     sync.Mutex
	out     io.Writer
	mu      sync.Mutex
	streams map[uint32]*stream
	next    uint32
	once    sync.Once
	err     error
}

func serve(ln net.Listener, in io.Reader, out io.Writer) error {
	r := &relay{ln: ln, out: out, streams: map[uint32]*stream{}}
	if err := r.send(frameHello, 0, []byte(hello)); err != nil {
		ln.Close()
		return err
	}
	go func() { r.stop(r.fromNode(in)) }()
	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				break
			}
			// Out of file descriptors and the like: the next one may go through.
			time.Sleep(50 * time.Millisecond)
			continue
		}
		r.open(conn)
	}
	r.mu.Lock()
	for _, s := range r.streams {
		s.kill()
	}
	r.mu.Unlock()
	// The listener closes only in stop: once.Do returns after it set the error.
	r.once.Do(func() {})
	return r.err
}

// stop ends the relay once: its standard input ended (nil) or a side of the channel broke.
func (r *relay) stop(err error) {
	r.once.Do(func() {
		r.err = err
		r.ln.Close()
	})
}

func (r *relay) send(kind byte, id uint32, payload []byte) error {
	frame := make([]byte, frameHeader+len(payload))
	frame[0] = kind
	binary.BigEndian.PutUint32(frame[1:5], id)
	binary.BigEndian.PutUint32(frame[5:9], uint32(len(payload)))
	copy(frame[frameHeader:], payload)
	r.wmu.Lock()
	defer r.wmu.Unlock()
	_, err := r.out.Write(frame)
	if err != nil {
		go r.stop(fmt.Errorf("the channel's output broke: %w", err))
	}
	return err
}

func readFrame(br *bufio.Reader) (byte, uint32, []byte, error) {
	var head [frameHeader]byte
	if _, err := io.ReadFull(br, head[:]); err != nil {
		return 0, 0, nil, err
	}
	n := binary.BigEndian.Uint32(head[5:9])
	if n > maxPayload {
		return 0, 0, nil, fmt.Errorf("a frame of %d bytes is past the limit", n)
	}
	payload := make([]byte, n)
	if _, err := io.ReadFull(br, payload); err != nil {
		return 0, 0, nil, err
	}
	return head[0], binary.BigEndian.Uint32(head[1:5]), payload, nil
}

// fromNode reads the node's frames until its standard input ends.
func (r *relay) fromNode(in io.Reader) error {
	br := bufio.NewReaderSize(in, 2*maxPayload)
	for {
		kind, id, payload, err := readFrame(br)
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
		if kind != frameData && kind != frameEnd && kind != frameReset {
			return fmt.Errorf("unknown frame type %d", kind)
		}
		r.mu.Lock()
		s := r.streams[id]
		if s != nil && kind != frameData {
			delete(r.streams, id)
		}
		r.mu.Unlock()
		if s == nil {
			continue
		}
		switch kind {
		case frameData:
			if !s.push(payload) {
				r.drop(s)
				_ = r.send(frameReset, id, nil)
			}
		case frameEnd:
			s.end()
		case frameReset:
			s.kill()
		}
	}
}

func (r *relay) open(conn net.Conn) {
	r.mu.Lock()
	if len(r.streams) >= maxStreams {
		r.mu.Unlock()
		conn.Close()
		return
	}
	r.next++
	s := &stream{id: r.next, conn: conn}
	s.cond = sync.NewCond(&s.mu)
	r.streams[s.id] = s
	r.mu.Unlock()
	if r.send(frameOpen, s.id, nil) != nil {
		r.drop(s)
		return
	}
	go r.toNode(s)
	go r.drain(s)
}

func (r *relay) drop(s *stream) {
	r.mu.Lock()
	delete(r.streams, s.id)
	r.mu.Unlock()
	s.kill()
}

// toNode carries what the client sends, until it closes its half (END) or the connection breaks (RESET).
func (r *relay) toNode(s *stream) {
	buf := make([]byte, maxPayload)
	for {
		n, err := s.conn.Read(buf)
		if n > 0 && r.send(frameData, s.id, buf[:n]) != nil {
			return
		}
		if err == nil {
			continue
		}
		if s.isGone() {
			return
		}
		if errors.Is(err, io.EOF) {
			_ = r.send(frameEnd, s.id, nil)
		} else {
			r.drop(s)
			_ = r.send(frameReset, s.id, nil)
		}
		return
	}
}

// stream is one connection: what the node sent waits in its queue until the client takes it.
type stream struct {
	id      uint32
	conn    net.Conn
	mu      sync.Mutex
	cond    *sync.Cond
	queue   [][]byte
	pending int
	ending  bool
	gone    bool
}

func (s *stream) push(b []byte) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.gone {
		return true
	}
	if s.pending+len(b) > maxPendingBytes {
		return false
	}
	s.queue = append(s.queue, b)
	s.pending += len(b)
	s.cond.Signal()
	return true
}

func (s *stream) end() {
	s.mu.Lock()
	s.ending = true
	s.cond.Signal()
	s.mu.Unlock()
}

func (s *stream) kill() {
	s.mu.Lock()
	already := s.gone
	s.gone = true
	s.cond.Signal()
	s.mu.Unlock()
	if !already {
		s.conn.Close()
	}
}

func (s *stream) isGone() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.gone
}

// drain writes the queue to the client; after END and an empty queue it closes the connection.
// A client that can't be written to any more is gone: the node hears RESET.
func (r *relay) drain(s *stream) {
	for {
		s.mu.Lock()
		for len(s.queue) == 0 && !s.ending && !s.gone {
			s.cond.Wait()
		}
		if s.gone {
			s.mu.Unlock()
			return
		}
		if len(s.queue) == 0 {
			s.mu.Unlock()
			s.kill()
			return
		}
		chunk := s.queue[0]
		s.queue = s.queue[1:]
		s.pending -= len(chunk)
		s.mu.Unlock()
		if _, err := s.conn.Write(chunk); err != nil {
			if !s.isGone() {
				r.drop(s)
				_ = r.send(frameReset, s.id, nil)
			}
			return
		}
	}
}
