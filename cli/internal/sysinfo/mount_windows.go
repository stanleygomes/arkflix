//go:build windows

// Package sysinfo: o que depende do sistema (ponto de montagem e disco).
package sysinfo

import "path/filepath"

// IsMountPoint no Windows: só a raiz de um drive (E:\) conta.
func IsMountPoint(dir string) bool {
	clean := filepath.Clean(dir)
	return filepath.VolumeName(clean)+`\` == clean
}

// DiskUsage no Windows: sem número (o library mostra o resto mesmo assim).
func DiskUsage(string) (free, total uint64) { return 0, 0 }
