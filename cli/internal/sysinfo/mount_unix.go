//go:build !windows

// Package sysinfo: o que depende do sistema (ponto de montagem e disco).
package sysinfo

import (
	"path/filepath"
	"syscall"
)

// IsMountPoint: a pasta está noutro dispositivo que a pasta de cima.
func IsMountPoint(dir string) bool {
	var self, parent syscall.Stat_t
	if syscall.Stat(dir, &self) != nil || syscall.Stat(filepath.Dir(filepath.Clean(dir)), &parent) != nil {
		return false
	}
	if self.Dev != parent.Dev {
		return true
	}
	return self.Ino == parent.Ino // a raiz (/) é ponto de montagem de si mesma
}

// DiskUsage: espaço livre e total do disco da pasta.
func DiskUsage(dir string) (free, total uint64) {
	var st syscall.Statfs_t
	if syscall.Statfs(dir, &st) != nil {
		return 0, 0
	}
	return st.Bavail * uint64(st.Bsize), st.Blocks * uint64(st.Bsize)
}
