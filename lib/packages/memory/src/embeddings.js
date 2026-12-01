/**
 * Embedding Providers for LivingMemory (`memories_vec_chunks`).
 *
 * Supports:
 *   1. OpenAI-compatible `/embeddings` endpoint (with timeout + automatic fallback).
 *   2. Deterministic, zero-dependency local signed feature-hashing embeddings
 *      (`local-ngram-hash-128`) covering both CJK unigrams/bigrams and Latin words/trigrams.
 *
 * Vector space safety invariant:
 *   `embedBatch` always reports the exact `modelId` and `dims` that produced the returned
 *   vectors, so remote->local fallback never mixes incompatible vector spaces in SQLite.
 */

import { createHash } from 'node:crypto';

                                       
                           
                        
                                            
                                 
 

                                    
                           
                        
                                                                      
                                   
                             
                          
                                  
                                   
     
 

export function embeddingContentHash(text        )         {
  return createHash('sha256').update(text.trim()).digest('hex');
}

function fnv1a32(input        , seed = 0x811c9dc5)         {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function extractEmbeddingFeatures(text        )                                                            {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return [];

  const features                                                            = [];

  // Latin words and character trigrams (helps morphological/typo overlap)
  const latinMatches = normalized.match(/[a-z0-9_]{2,}/g) ?? [];
  for (const word of latinMatches) {
    features.push({ feat: `w:${word}`, weight: 1.3 });
    if (word.length >= 4) {
      for (let i = 0; i <= word.length - 3; i += 1) {
        features.push({ feat: `t:${word.slice(i, i + 3)}`, weight: 0.45 });
      }
    }
  }

  // CJK unigrams + bigrams (critical for Chinese semantic overlap)
  const cjkRuns = normalized.match(/[\u4e00-\u9fff\u3400-\u4dbf]+/g) ?? [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i += 1) {
      features.push({ feat: `c1:${run[i]}`, weight: 0.65 });
      if (i + 1 < run.length) {
        features.push({ feat: `c2:${run.slice(i, i + 2)}`, weight: 1.5 });
      }
    }
  }

  return features;
}

export function computeLocalHashEmbedding(text        , dims = 128)               {
  const vec = new Float32Array(dims);
  const features = extractEmbeddingFeatures(text);
  if (features.length === 0) return vec;

  for (const { feat, weight } of features) {
    const h1 = fnv1a32(feat, 0x811c9dc5);
    const h2 = fnv1a32(feat, 0x9e3779b1);
    const idx = h1 % dims;
    const sign = (h2 & 1) === 0 ? 1.0 : -1.0;
    vec[idx] += sign * weight;
  }

  let normSq = 0;
  for (let i = 0; i < dims; i += 1) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 1e-8) {
    for (let i = 0; i < dims; i += 1) {
      vec[i] /= norm;
    }
  }
  return vec;
}

export class LocalHashEmbeddingProvider                              {
           modelId        ;
           dims        ;

  constructor(dims = 128) {
    this.dims = Math.max(32, Math.floor(dims));
    this.modelId = `local-ngram-hash-${this.dims}`;
  }

  async embedBatch(texts                   )                                {
    return {
      modelId: this.modelId,
      dims: this.dims,
      vectors: texts.map((t) => computeLocalHashEmbedding(t, this.dims)),
      fallbackUsed: false,
    };
  }

  async embedOne(text        )           
                             
                          
                                  
                                   
     {
    return {
      modelId: this.modelId,
      dims: this.dims,
      vector: computeLocalHashEmbedding(text, this.dims),
      fallbackUsed: false,
    };
  }
}

                                        
                           
                           
                         
                         
                              
                                        
                                    
 

export class OpenAiCompatibleEmbeddingProvider                              {
           modelId        ;
           dims        ;
                   baseUrl        ;
                   apiKey                    ;
                   model        ;
                   timeoutMs        ;
                   fallback                   ;
                   fetchImpl              ;

  constructor(cfg                       ) {
    this.baseUrl = cfg.baseUrl.replace(/\/+$/, '');
    this.apiKey = cfg.apiKey;
    this.model = cfg.model;
    this.modelId = `openai:${cfg.model}`;
    this.dims = cfg.dims ?? 1536;
    this.timeoutMs = cfg.timeoutMs ?? 8000;
    this.fallback = cfg.fallback ?? new LocalHashEmbeddingProvider(128);
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  async embedBatch(texts                   )                                {
    if (texts.length === 0) {
      return { modelId: this.modelId, dims: this.dims, vectors: [], fallbackUsed: false };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers                         = {
        'Content-Type': 'application/json',
      };
      if (this.apiKey) {
        headers.Authorization = `Bearer ${this.apiKey}`;
      }
      const res = await this.fetchImpl(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.model,
          input: [...texts],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json())     
                                                               
       ;
      if (!Array.isArray(json.data) || json.data.length !== texts.length) {
        throw new Error('Malformed embeddings response payload');
      }
      const sorted = [...json.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const vectors = sorted.map((item) => {
        if (!Array.isArray(item.embedding) || item.embedding.length === 0) {
          throw new Error('Empty embedding vector returned');
        }
        return Float32Array.from(item.embedding);
      });
      return {
        modelId: this.modelId,
        dims: vectors[0].length,
        vectors,
        fallbackUsed: false,
      };
    } catch {
      const fb = await this.fallback.embedBatch(texts);
      return {
        ...fb,
        fallbackUsed: true,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async embedOne(text        )           
                             
                          
                                  
                                   
     {
    const batch = await this.embedBatch([text]);
    return {
      modelId: batch.modelId,
      dims: batch.dims,
      vector: batch.vectors[0] ?? new Float32Array(batch.dims),
      fallbackUsed: batch.fallbackUsed,
    };
  }
}

export function createDefaultEmbeddingProvider(opts    
                            
                           
                          
                              
 )                    {
  const local = new LocalHashEmbeddingProvider(opts?.localDims ?? 128);
  if (opts?.baseUrl && opts?.model) {
    return new OpenAiCompatibleEmbeddingProvider({
      baseUrl: opts.baseUrl,
      apiKey: opts.apiKey,
      model: opts.model,
      fallback: local,
    });
  }
  return local;
}


//# sourceURL=packages\memory\src\embeddings.ts