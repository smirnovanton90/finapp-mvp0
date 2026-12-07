"""Finatic MCP server (local AI integration MVP)."""

from mcp_server.server import create_mcp, get_mcp_app, mcp_lifespan

__all__ = ["create_mcp", "get_mcp_app", "mcp_lifespan"]
