#!/bin/bash
cd "$(dirname "$0")"
PORT=${PORT:-3001} node server.js
