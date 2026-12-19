"""Social Network Analysis & Symbolic Capital Competition Engine.

Adapted cleanly from astrbot_plugin_companion/src/companion/sna with extensions
for the SCP Human-AI-Audience triangle and symbolic capital displacement.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
import hashlib
import importlib
import importlib.util
from pathlib import Path
from typing import Protocol, runtime_checkable


@dataclass(frozen=True, slots=True)
class Interaction:
    source: str
    target: str
    kind: str = "message"
    weight: float = 1.0
    ts: float = 0.0
    group_id: str = ""
    sentiment: float = 0.0


@dataclass
class SNAConfig:
    window_days: float = 30.0
    min_edge_weight: float = 1.0
    max_nodes: int = 300
    directed: bool = False
    mask_labels: bool = True
    now_ts: float = 0.0
    kinds: tuple[str, ...] = field(default_factory=tuple)
    group_ids: tuple[str, ...] = field(default_factory=tuple)

    def allows(self, interaction: Interaction) -> bool:
        if self.group_ids and interaction.group_id not in self.group_ids:
            return False
        if self.kinds and interaction.kind not in self.kinds:
            return False
        if self.window_days > 0 and self.now_ts > 0:
            cutoff = self.now_ts - self.window_days * 86_400.0
            if interaction.ts and interaction.ts < cutoff:
                return False
        return True


class SocialGraph:
    def __init__(self, *, directed: bool = False) -> None:
        self.directed = bool(directed)
        self.nodes: dict[str, dict] = {}
        self.edges: dict[tuple[str, str], dict] = {}

    def ensure_node(self, node_id: str, *, label: str = "", group_id: str = "") -> None:
        if not node_id:
            return
        node = self.nodes.setdefault(
            node_id, {"label": label or node_id, "weight": 0.0, "positive_in": 0.0, "groups": set()}
        )
        if label and node["label"] == node_id:
            node["label"] = label
        if group_id:
            node["groups"].add(group_id)

    def add(self, interaction: Interaction) -> None:
        source, target = interaction.source, interaction.target
        if not source or not target or source == target:
            return
        weight = max(0.0, float(interaction.weight))
        if weight <= 0:
            return
        key = (source, target)
        if not self.directed:
            key = tuple(sorted(key))
        self.ensure_node(source, group_id=interaction.group_id)
        self.ensure_node(target, group_id=interaction.group_id)
        edge = self.edges.setdefault(key, {"weight": 0.0, "kinds": set(), "last_ts": 0.0, "sentiment_sum": 0.0})
        edge["weight"] += weight
        edge["kinds"].add(interaction.kind)
        edge["last_ts"] = max(float(edge["last_ts"]), float(interaction.ts))
        edge["sentiment_sum"] += weight * float(interaction.sentiment)
        self.nodes[source]["weight"] += weight
        self.nodes[target]["weight"] += weight
        if interaction.sentiment >= 0.0:
            self.nodes[target]["positive_in"] += weight * (0.5 + 0.5 * float(interaction.sentiment))

    def prune(self, min_weight: float) -> None:
        if min_weight <= 0:
            return
        for key in [k for k, edge in self.edges.items() if edge["weight"] < min_weight]:
            del self.edges[key]
        used = {node for key in self.edges for node in key}
        for node in [n for n in self.nodes if n not in used]:
            del self.nodes[node]

    def adjacency(self) -> dict[str, dict[str, float]]:
        adj: dict[str, dict[str, float]] = {node: {} for node in self.nodes}
        for (source, target), edge in self.edges.items():
            weight = float(edge["weight"])
            adj[source][target] = adj[source].get(target, 0.0) + weight
            if not self.directed:
                adj[target][source] = adj[target].get(source, 0.0) + weight
        return adj

    def weighted_degree(self) -> dict[str, float]:
        return {node: float(sum(neighbors.values())) for node, neighbors in self.adjacency().items()}

    def summary(self) -> dict[str, float]:
        nodes = len(self.nodes)
        edges = len(self.edges)
        possible = nodes * (nodes - 1) if self.directed else nodes * (nodes - 1) / 2
        density = edges / possible if possible else 0.0
        return {"nodes": float(nodes), "edges": float(edges), "density": round(density, 4)}


def degree_centrality(adj: dict[str, dict[str, float]]) -> dict[str, float]:
    total = max(1, len(adj) - 1)
    return {node: len(neighbors) / total for node, neighbors in adj.items()}


def pagerank(
    adj: dict[str, dict[str, float]],
    *,
    alpha: float = 0.85,
    iterations: int = 100,
    tolerance: float = 1e-9,
) -> dict[str, float]:
    nodes = sorted(adj)
    count = len(nodes)
    if count == 0:
        return {}
    rank = {node: 1.0 / count for node in nodes}
    out_weight = {node: sum(adj[node].values()) for node in nodes}
    for _ in range(max(1, iterations)):
        fresh = {node: (1.0 - alpha) / count for node in nodes}
        dangling = sum(rank[node] for node in nodes if out_weight[node] <= 0)
        for node in nodes:
            if out_weight[node] <= 0:
                continue
            share = alpha * rank[node] / out_weight[node]
            for target, weight in adj[node].items():
                fresh[target] = fresh.get(target, 0.0) + share * weight
        if dangling:
            for node in nodes:
                fresh[node] += alpha * dangling / count
        delta = sum(abs(fresh[node] - rank[node]) for node in nodes)
        rank = fresh
        if delta < tolerance:
            break
    return rank


def betweenness(adj: dict[str, dict[str, float]], *, directed: bool = False) -> dict[str, float]:
    nodes = sorted(adj)
    centrality = {node: 0.0 for node in nodes}
    for source in nodes:
        stack: list[str] = []
        predecessors: dict[str, list[str]] = {node: [] for node in nodes}
        sigma = {node: 0.0 for node in nodes}
        sigma[source] = 1.0
        distance: dict[str, int] = {source: 0}
        queue = deque([source])
        while queue:
            node = queue.popleft()
            stack.append(node)
            for neighbor in adj[node]:
                if neighbor not in distance:
                    distance[neighbor] = distance[node] + 1
                    queue.append(neighbor)
                if distance[neighbor] == distance[node] + 1:
                    sigma[neighbor] += sigma[node]
                    predecessors[neighbor].append(node)
        delta = {node: 0.0 for node in nodes}
        while stack:
            node = stack.pop()
            for previous in predecessors[node]:
                if sigma[node] > 0:
                    delta[previous] += (sigma[previous] / sigma[node]) * (1.0 + delta[node])
            if node != source:
                centrality[node] += delta[node]
    if not directed:
        centrality = {node: value / 2.0 for node, value in centrality.items()}
    return centrality


def louvain_communities(
    adj: dict[str, dict[str, float]],
    *,
    max_passes: int = 16,
    resolution: float = 1.0,
) -> dict[str, int]:
    """Pure-Python deterministic weighted Louvain modularity community assignment.

    Aligned with `astrbot_plugin_livingmemory` GraphHandler:
      - Self-loops ignored for clustering; parallel weights already summed in `adj`.
      - Connected nodes clustered via greedy modularity gain (`delta Q > 1e-9`).
      - Isolated nodes grouped into a compact trailing community island.
    """
    nodes = sorted(adj.keys())
    if not nodes:
        return {}

    k_i: dict[str, float] = {}
    connected: list[str] = []
    isolates: list[str] = []
    for n in nodes:
        deg_w = sum(float(w) for nb, w in adj[n].items() if nb != n and float(w) > 0.0)
        k_i[n] = deg_w
        if deg_w > 0.0:
            connected.append(n)
        else:
            isolates.append(n)

    total_m2 = sum(k_i[n] for n in connected)
    if total_m2 <= 0.0:
        return {n: 0 for n in nodes}

    comm_of: dict[str, int] = {n: idx for idx, n in enumerate(connected)}
    tot_weight: dict[int, float] = {idx: k_i[n] for idx, n in enumerate(connected)}

    for _ in range(max_passes):
        moved = False
        for n in connected:
            cur_c = comm_of[n]
            ki = k_i[n]
            tot_weight[cur_c] -= ki

            # Sum weights from n to each neighboring community
            nb_comm_w: dict[int, float] = {}
            for nb, w in adj[n].items():
                if nb == n or nb not in comm_of:
                    continue
                fw = float(w)
                if fw <= 0.0:
                    continue
                c = comm_of[nb]
                nb_comm_w[c] = nb_comm_w.get(c, 0.0) + fw

            best_c = cur_c
            best_gain = nb_comm_w.get(cur_c, 0.0) - resolution * (tot_weight[cur_c] * ki) / total_m2
            for cand_c, w_in in sorted(nb_comm_w.items()):
                gain = w_in - resolution * (tot_weight.get(cand_c, 0.0) * ki) / total_m2
                if gain > best_gain + 1e-9:
                    best_gain = gain
                    best_c = cand_c

            comm_of[n] = best_c
            tot_weight[best_c] = tot_weight.get(best_c, 0.0) + ki
            if best_c != cur_c:
                moved = True
        if not moved:
            break

    groups: dict[int, list[str]] = {}
    for n, c in comm_of.items():
        groups.setdefault(c, []).append(n)
    ordered = sorted(groups.values(), key=lambda members: (-len(members), members[0]))
    if isolates:
        ordered.append(isolates)

    result: dict[str, int] = {}
    for cid, members in enumerate(ordered):
        for n in members:
            result[n] = cid
    return result


def label_propagation(adj: dict[str, dict[str, float]], *, iterations: int = 20) -> dict[str, str]:
    nodes = sorted(adj)
    labels = {node: node for node in nodes}
    for _ in range(max(1, iterations)):
        changed = False
        for node in nodes:
            weights: dict[str, float] = {}
            for neighbor, weight in adj[node].items():
                label = labels[neighbor]
                weights[label] = weights.get(label, 0.0) + float(weight)
            if not weights:
                continue
            best = min(weights.items(), key=lambda item: (-item[1], item[0]))[0]
            if labels[node] != best:
                labels[node] = best
                changed = True
        if not changed:
            break
    groups: dict[str, list[str]] = {}
    for node, label in labels.items():
        groups.setdefault(label, []).append(node)
    ordered = sorted(groups.values(), key=lambda members: (-len(members), members[0]))
    normalized: dict[str, str] = {}
    for index, members in enumerate(ordered):
        for node in members:
            normalized[node] = f"c{index}"
    return normalized


@runtime_checkable
class InfluenceAlgorithm(Protocol):
    name: str

    def score(self, graph: SocialGraph) -> dict[str, float]:
        ...


class HybridInfluence:
    name = "hybrid_pagerank_degree"

    def score(self, graph: SocialGraph) -> dict[str, float]:
        adj = graph.adjacency()
        rank = pagerank(adj)
        degree = graph.weighted_degree()
        rank_norm = _normalize(rank)
        degree_norm = _normalize(degree)
        return {
            node: round(0.6 * rank_norm.get(node, 0.0) + 0.4 * degree_norm.get(node, 0.0), 6)
            for node in graph.nodes
        }


def _normalize(scores: dict[str, float]) -> dict[str, float]:
    if not scores:
        return {}
    low = min(scores.values())
    high = max(scores.values())
    if high <= low:
        return {node: 0.0 for node in scores}
    return {node: (value - low) / (high - low) for node, value in scores.items()}


def mask_node_id(raw_id: str) -> str:
    digest = hashlib.sha256(raw_id.encode("utf-8")).hexdigest()[:10]
    return f"n_{digest}"


def compute_symbolic_capital(
    interactions: list[Interaction],
    *,
    ai_node_id: str,
    target_person_id: str,
    baseline_scores: dict[str, float] | None = None,
) -> dict[str, float]:
    """Compute SCP symbolic capital displacement pressure in a group triangle."""
    graph = SocialGraph(directed=False)
    for item in interactions:
        graph.add(item)
    if not graph.nodes:
        return {
            "ai_capital": 0.0,
            "person_capital": 0.0,
            "core_mean_capital": 0.0,
            "displacement_pressure": 0.0,
        }

    scores = HybridInfluence().score(graph)
    ai_cap = float(scores.get(ai_node_id, 0.0))
    person_cap = float(scores.get(target_person_id, 0.0))
    human_caps = [val for node, val in scores.items() if node != ai_node_id]
    core_mean = sum(human_caps) / len(human_caps) if human_caps else 0.0

    pre = float((baseline_scores or {}).get(target_person_id, person_cap))
    eps = 1e-6
    erosion = max(0.0, (pre - person_cap) / (pre + eps))
    pressure = erosion * (ai_cap / (core_mean + eps))
    return {
        "ai_capital": round(ai_cap, 6),
        "person_capital": round(person_cap, 6),
        "core_mean_capital": round(core_mean, 6),
        "displacement_pressure": round(min(2.0, pressure), 6),
    }


def build_privacy_payload(
    interactions: list[Interaction],
    *,
    config: SNAConfig | None = None,
    algorithm: InfluenceAlgorithm | None = None,
) -> dict:
    cfg = config or SNAConfig()
    algo = algorithm or HybridInfluence()
    graph = SocialGraph(directed=cfg.directed)
    for item in interactions:
        if cfg.allows(item):
            graph.add(item)
    graph.prune(cfg.min_edge_weight)
    adj = graph.adjacency()
    influence = algo.score(graph)
    pr = pagerank(adj)
    deg = degree_centrality(adj)
    btw = betweenness(adj, directed=cfg.directed)
    comm = louvain_communities(adj)
    labels = label_propagation(adj)

    nodes_out = []
    for node_id in sorted(graph.nodes):
        masked_id = mask_node_id(node_id) if cfg.mask_labels else node_id
        cid = int(comm.get(node_id, 0))
        nodes_out.append({
            "id": masked_id,
            "label": f"user_{masked_id[2:6]}" if cfg.mask_labels else node_id,
            "influence": round(float(influence.get(node_id, 0.0)), 6),
            "pagerank": round(float(pr.get(node_id, 0.0)), 6),
            "degree": round(float(deg.get(node_id, 0.0)), 6),
            "betweenness": round(float(btw.get(node_id, 0.0)), 6),
            "community": cid,
            "propagatedCommunity": labels.get(node_id),
            "communityLabel": f"c{cid}",
        })

    edges_out = []
    for (src, dst), edge in sorted(graph.edges.items()):
        edges_out.append({
            "source": mask_node_id(src) if cfg.mask_labels else src,
            "target": mask_node_id(dst) if cfg.mask_labels else dst,
            "weight": round(float(edge["weight"]), 4),
            "kinds": sorted(edge["kinds"]),
            "last_ts": float(edge["last_ts"]),
        })

    return {
        "meta": {
            **graph.summary(),
            "algorithm": algo.name,
            "masked": cfg.mask_labels,
            "communityCount": len({n["community"] for n in nodes_out}),
        },
        "nodes": nodes_out,
        "edges": edges_out,
    }


def load_external_algorithm(
    module_name: str,
    *,
    path: str | Path | None = None,
    attribute: str = "ALGORITHM",
) -> InfluenceAlgorithm:
    if path is not None:
        file_path = Path(path)
        if not file_path.is_file():
            raise FileNotFoundError(f"algorithm file not found: {file_path}")
        spec = importlib.util.spec_from_file_location(module_name, file_path)
        if spec is None or spec.loader is None:
            raise ImportError(f"cannot load algorithm from {file_path}")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    else:
        module = importlib.import_module(module_name)
    candidate = getattr(module, attribute, None)
    if candidate is None or not isinstance(candidate, InfluenceAlgorithm):
        raise TypeError(f"{attribute} must implement InfluenceAlgorithm(name, score)")
    return candidate
