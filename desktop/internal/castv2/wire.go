// Package castv2 fala o protocolo Cast (CASTV2) direto com um Chromecast: TLS
// na porta 8009, mensagens com tamanho na frente e um protobuf simples
// (CastMessage). O protobuf é montado à mão (são 7 campos), sem dependência.
package castv2

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

// message é o CastMessage do protocolo (só payload de texto, que é JSON).
type message struct {
	Source, Dest, Namespace string
	Payload                 string
}

const maxFrame = 1 << 20

func putVarint(b []byte, v uint64) []byte { return binary.AppendUvarint(b, v) }

func putString(b []byte, field int, s string) []byte {
	b = putVarint(b, uint64(field<<3|2))
	b = putVarint(b, uint64(len(s)))
	return append(b, s...)
}

func (m message) encode() []byte {
	var b []byte
	b = putVarint(b, 1<<3|0) // protocol_version = CASTV2_1_0
	b = putVarint(b, 0)
	b = putString(b, 2, m.Source)
	b = putString(b, 3, m.Dest)
	b = putString(b, 4, m.Namespace)
	b = putVarint(b, 5<<3|0) // payload_type = STRING
	b = putVarint(b, 0)
	b = putString(b, 6, m.Payload)
	return b
}

func decode(b []byte) (message, error) {
	var m message
	for len(b) > 0 {
		key, n := binary.Uvarint(b)
		if n <= 0 {
			return m, errors.New("castv2: protobuf truncado")
		}
		b = b[n:]
		field, typ := int(key>>3), key&7
		switch typ {
		case 0: // varint
			_, n := binary.Uvarint(b)
			if n <= 0 {
				return m, errors.New("castv2: protobuf truncado")
			}
			b = b[n:]
		case 2: // bytes
			l, n := binary.Uvarint(b)
			if n <= 0 || uint64(len(b)-n) < l {
				return m, errors.New("castv2: protobuf truncado")
			}
			v := string(b[n : n+int(l)])
			b = b[n+int(l):]
			switch field {
			case 2:
				m.Source = v
			case 3:
				m.Dest = v
			case 4:
				m.Namespace = v
			case 6:
				m.Payload = v
			}
		default:
			return m, fmt.Errorf("castv2: tipo de campo %d não suportado", typ)
		}
	}
	return m, nil
}

func writeFrame(w io.Writer, m message) error {
	body := m.encode()
	buf := binary.BigEndian.AppendUint32(nil, uint32(len(body)))
	_, err := w.Write(append(buf, body...))
	return err
}

func readFrame(r io.Reader) (message, error) {
	var hdr [4]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return message{}, err
	}
	n := binary.BigEndian.Uint32(hdr[:])
	if n == 0 || n > maxFrame {
		return message{}, fmt.Errorf("castv2: mensagem de %d bytes", n)
	}
	body := make([]byte, n)
	if _, err := io.ReadFull(r, body); err != nil {
		return message{}, err
	}
	return decode(body)
}
