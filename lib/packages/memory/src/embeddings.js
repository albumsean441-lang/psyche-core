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

                               
          
            
            
            
               
            
                 

                                        
                                        
                            
                           
                          
                         
                               
                              
                                        
                                    
                                              
                                  
 

                                                             
                           
                         
  

function trimTrailingSlashes(url        )         {
  return url.trim().replace(/\/+$/, '');
}

export function resolveEmbeddingProtocol(opts    
                                        
                            
                          
 )                                     {
  const explicit = opts?.protocol;
  if (explicit && explicit !== 'auto') {
    return explicit;
  }
  const baseUrl = (opts?.baseUrl ?? '').trim().toLowerCase();
  const model = (opts?.model ?? '').trim();
  if (!baseUrl && !model) return 'local_hash';
  if (baseUrl.includes('11434') || baseUrl.includes('/api/embed')) {
    return model ? 'ollama' : 'local_hash';
  }
  if (baseUrl.includes('generativelanguage.googleapis.com') || baseUrl.includes('batchembedcontents')) {
    return model ? 'gemini' : 'local_hash';
  }
  if (baseUrl.includes('dashscope.aliyuncs.com') && !baseUrl.includes('/compatible-mode')) {
    return model ? 'dashscope' : 'local_hash';
  }
  if (baseUrl.includes('api.cohere.') || baseUrl.endsWith('/v2/embed')) {
    return model ? 'cohere' : 'local_hash';
  }
  if (baseUrl && model) {
    return 'openai';
  }
  return 'local_hash';
}

export class MultiProtocolEmbeddingProvider                              {
           protocol                                                   ;
           modelId        ;
           dims        ;
                   baseUrl        ;
                   apiKey                    ;
                   model        ;
                   outputDims                    ;
                   timeoutMs        ;
                   fallback                   ;
                   fetchImpl              ;
                   onError                           ;
                   onSuccess             ;

  constructor(
    cfg                           
                                                                           
                             
     ,
  ) {
    this.protocol = cfg.protocol;
    const rawModel = cfg.model.trim();
    this.model =
      this.protocol === 'gemini' ? rawModel.replace(/^models\//i, '') : rawModel;
    this.baseUrl = trimTrailingSlashes(cfg.baseUrl || defaultBaseUrlForProtocol(this.protocol));
    this.apiKey = cfg.apiKey;
    this.outputDims =
      typeof cfg.outputDims === 'number' && Number.isFinite(cfg.outputDims) && cfg.outputDims > 0
        ? Math.round(cfg.outputDims)
        : undefined;
    this.dims = this.outputDims ?? cfg.dims ?? (this.protocol === 'gemini' ? 768 : 1536);
    this.modelId = `${this.protocol}:${this.model}`;
    this.timeoutMs = Math.max(200, cfg.timeoutMs ?? 8000);
    this.fallback = cfg.fallback ?? new LocalHashEmbeddingProvider(128);
    this.fetchImpl = cfg.fetchImpl ?? fetch;
    this.onError = cfg.onError;
    this.onSuccess = cfg.onSuccess;
  }

  async embedBatch(texts                   )                                {
    if (texts.length === 0) {
      return { modelId: this.modelId, dims: this.dims, vectors: [], fallbackUsed: false };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const vectors = await this.fetchVectors(texts, controller.signal);
      if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
        throw new Error('Malformed or empty embedding vector payload');
      }
      this.onSuccess?.();
      return {
        modelId: this.modelId,
        dims: vectors[0].length,
        vectors,
        fallbackUsed: false,
      };
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : String(err));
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

          async postJson(
    url        ,
    body         ,
    signal             ,
    extraHeaders                         ,
  )                    {
    const headers                         = {
      'Content-Type': 'application/json',
      ...(extraHeaders ?? {}),
    };
    if (this.apiKey && !extraHeaders?.Authorization && !extraHeaders?.['x-goog-api-key']) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }
    return this.fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  }

          async fetchVectors(texts                   , signal             )                          {
    if (this.protocol === 'ollama') {
      return this.fetchOllama(texts, signal);
    }
    if (this.protocol === 'gemini') {
      return this.fetchGemini(texts, signal);
    }
    if (this.protocol === 'dashscope') {
      return this.fetchDashScope(texts, signal);
    }
    if (this.protocol === 'cohere') {
      return this.fetchCohere(texts, signal);
    }
    return this.fetchOpenAi(texts, signal);
  }

          async fetchOpenAi(texts                   , signal             )                          {
    const url = /\/embeddings$/i.test(this.baseUrl) ? this.baseUrl : `${this.baseUrl}/embeddings`;
    const res = await this.postJson(
      url,
      {
        model: this.model,
        input: [...texts],
        ...(this.outputDims ? { dimensions: this.outputDims } : {}),
      },
      signal,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json())                                                              ;
    if (!Array.isArray(json.data) || json.data.length !== texts.length) {
      throw new Error('Malformed OpenAI embeddings response payload');
    }
    const sorted = [...json.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return sorted.map((item) => Float32Array.from(item.embedding ?? []));
  }

          async fetchOllama(texts                   , signal             )                          {
    const embedUrl = /\/api\/embed(?:dings)?$/i.test(this.baseUrl)
      ? this.baseUrl
      : `${this.baseUrl}/api/embed`;
    const res = await this.postJson(
      embedUrl,
      {
        model: this.model,
        input: [...texts],
        ...(this.outputDims ? { dimensions: this.outputDims } : {}),
      },
      signal,
    );
    if (res.status === 404 && !embedUrl.endsWith('/api/embeddings')) {
      const legacyUrl = `${this.baseUrl.replace(/\/api\/embed$/i, '')}/api/embeddings`;
      const vectors                 = [];
      for (const prompt of texts) {
        const legacyRes = await this.postJson(legacyUrl, { model: this.model, prompt }, signal);
        if (!legacyRes.ok) throw new Error(`HTTP ${legacyRes.status}`);
        const legacyJson = (await legacyRes.json())                            ;
        vectors.push(Float32Array.from(legacyJson.embedding ?? []));
      }
      return vectors;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json())                                                     ;
    if (Array.isArray(json.embeddings)) {
      return json.embeddings.map((row) => Float32Array.from(row ?? []));
    }
    if (Array.isArray(json.embedding) && texts.length === 1) {
      return [Float32Array.from(json.embedding)];
    }
    throw new Error('Malformed Ollama embeddings payload');
  }

          async fetchGemini(texts                   , signal             )                          {
    const url = /:(?:batchEmbedContents|embedContent)$/i.test(this.baseUrl)
      ? this.baseUrl
      : `${this.baseUrl}/models/${encodeURIComponent(this.model)}:batchEmbedContents`;
    const extraHeaders                         = this.apiKey ? { 'x-goog-api-key': this.apiKey } : {};
    const res = await this.postJson(
      url,
      {
        requests: texts.map((text) => ({
          model: `models/${this.model}`,
          content: { parts: [{ text }] },
          ...(this.outputDims ? { outputDimensionality: this.outputDims } : {}),
        })),
      },
      signal,
      extraHeaders,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json())     
                                                
                                        
     ;
    if (Array.isArray(json.embeddings)) {
      return json.embeddings.map((row) => Float32Array.from(row?.values ?? []));
    }
    if (Array.isArray(json.embedding?.values) && texts.length === 1) {
      return [Float32Array.from(json.embedding.values)];
    }
    throw new Error('Malformed Gemini embeddings payload');
  }

          async fetchDashScope(texts                   , signal             )                          {
    if (this.baseUrl.toLowerCase().includes('/compatible-mode')) {
      return this.fetchOpenAi(texts, signal);
    }
    const url = /\/services\/embeddings\//i.test(this.baseUrl)
      ? this.baseUrl
      : `${this.baseUrl}/api/v1/services/embeddings/text-embedding/text-embedding`;
    const res = await this.postJson(
      url,
      {
        model: this.model,
        input: { texts: [...texts] },
        parameters: {
          text_type: 'document',
          ...(this.outputDims ? { dimension: this.outputDims } : {}),
        },
      },
      signal,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json())     
                                                                                     
     ;
    const items = json.output?.embeddings;
    if (!Array.isArray(items) || items.length !== texts.length) {
      throw new Error('Malformed DashScope embeddings payload');
    }
    const sorted = [...items].sort((a, b) => (a.text_index ?? 0) - (b.text_index ?? 0));
    return sorted.map((item) => Float32Array.from(item.embedding ?? []));
  }

          async fetchCohere(texts                   , signal             )                          {
    const url = /\/embed$/i.test(this.baseUrl) ? this.baseUrl : `${this.baseUrl}/embed`;
    const res = await this.postJson(
      url,
      {
        model: this.model,
        texts: [...texts],
        input_type: 'search_document',
        embedding_types: ['float'],
      },
      signal,
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json())     
                                                       
     ;
    const rows = Array.isArray(json.embeddings) ? json.embeddings : json.embeddings?.float;
    if (!Array.isArray(rows) || rows.length !== texts.length) {
      throw new Error('Malformed Cohere embeddings payload');
    }
    return rows.map((row) => Float32Array.from(row ?? []));
  }
}

function defaultBaseUrlForProtocol(protocol                                                   )         {
  switch (protocol) {
    case 'ollama':
      return 'http://127.0.0.1:11434';
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta';
    case 'dashscope':
      return 'https://dashscope.aliyuncs.com';
    case 'cohere':
      return 'https://api.cohere.com/v2';
    case 'openai':
    default:
      return 'https://api.openai.com/v1';
  }
}

export class OpenAiCompatibleEmbeddingProvider extends MultiProtocolEmbeddingProvider {
  constructor(cfg                       ) {
    super({
      ...cfg,
      protocol: 'openai',
    });
  }
}

export function createDefaultEmbeddingProvider(opts    
                                        
                            
                           
                          
                              
                               
                              
                                    
                                              
                                  
 )                    {
  const local = new LocalHashEmbeddingProvider(opts?.localDims ?? 128);
  const resolvedProtocol = resolveEmbeddingProtocol(opts);
  const model = opts?.model?.trim();
  if (resolvedProtocol === 'local_hash' || !model) {
    return local;
  }
  return new MultiProtocolEmbeddingProvider({
    protocol: resolvedProtocol,
    baseUrl: opts?.baseUrl,
    apiKey: opts?.apiKey,
    model,
    outputDims: opts?.outputDims,
    timeoutMs: opts?.timeoutMs,
    fallback: local,
    fetchImpl: opts?.fetchImpl,
    onError: opts?.onError,
    onSuccess: opts?.onSuccess,
  });
}


//# sourceURL=packages\memory\src\embeddings.ts