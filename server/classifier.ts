export type CompatLevel = 'native' | 'supported' | 'partial' | 'incompatible';
export type LabTier = 'official' | 'quantizer' | 'community';

export interface ClassifiedModel {
  btih: string;
  btmh: string | null;
  org: string;
  repo: string;
  full_name: string;
  commit_sha: string | null;
  shard: string;
  magnet: string;
  webseed: string | null;
  is_btv2: number;
  lab_tier: LabTier;
  lab_group: string;
  family: string;
  category: string;
  format: string;
  quant: string | null;
  params_b: number | null;
  active_params_b: number | null;
  is_moe: number;
  size_bucket: string;
  est_ram_gb: number | null;
  compat_macos_arm: CompatLevel;
  compat_macos_intel: CompatLevel;
  compat_linux_cuda: CompatLevel;
  compat_linux_cpu: CompatLevel;
  compat_windows: CompatLevel;
  auto_runnable: number;
  recommended_runtime: string;
}

const OFFICIAL_LABS: Record<string, string> = {
  google: 'Google',
  qwen: 'Alibaba Qwen',
  'meta-llama': 'Meta',
  facebook: 'Meta',
  'deepseek-ai': 'DeepSeek',
  mistralai: 'Mistral AI',
  microsoft: 'Microsoft',
  nvidia: 'NVIDIA',
  openai: 'OpenAI',
  'openai-community': 'OpenAI',
  allenai: 'AllenAI (Ai2)',
  'ibm-granite': 'IBM Granite',
  apple: 'Apple',
  'zai-org': 'Z.ai (GLM)',
  thudm: 'Z.ai (GLM)',
  moonshotai: 'Moonshot (Kimi)',
  minimaxai: 'MiniMax',
  bytedance: 'ByteDance',
  'bytedance-seed': 'ByteDance Seed',
  'black-forest-labs': 'Black Forest Labs',
  stabilityai: 'Stability AI',
  'wan-ai': 'Alibaba Wan',
  coherelabs: 'Cohere',
  cohereforai: 'Cohere',
  tencent: 'Tencent',
  baidu: 'Baidu',
  'stepfun-ai': 'StepFun',
  '01-ai': '01.AI (Yi)',
  internlm: 'Shanghai AI Lab',
  opengvlab: 'Shanghai AI Lab',
  inclusionai: 'Ant InclusionAI',
  primeintellect: 'Prime Intellect',
  nousresearch: 'Nous Research',
  liquidai: 'Liquid AI',
  huggingfacetb: 'Hugging Face',
  huggingfaceh4: 'Hugging Face',
  huggingfacem4: 'Hugging Face',
  baai: 'BAAI',
  jinaai: 'Jina AI',
  'nomic-ai': 'Nomic AI',
  'alibaba-pai': 'Alibaba PAI',
  redhatai: 'Red Hat AI',
  'sentence-transformers': 'Sentence Transformers',
  timm: 'PyTorch (timm)',
  'helsinki-nlp': 'Helsinki-NLP',
  systran: 'Systran',
  ggerganov: 'llama.cpp (ggerganov)',
  tiiuae: 'TII (Falcon)',
  'xai-org': 'xAI',
  kyutai: 'Kyutai',
  zyphra: 'Zyphra',
  'ai21labs': 'AI21 Labs',
  'essentialai': 'Essential AI',
  'arcee-ai': 'Arcee AI',
  'openbmb': 'OpenBMB',
  'lgai-exaone': 'LG AI (EXAONE)',
  'naver-hyperclovax': 'NAVER',
  'upstage': 'Upstage',
  'sakanaai': 'Sakana AI',
  'servicenow': 'ServiceNow',
};

const QUANTIZER_ORGS = new Set([
  'unsloth',
  'bartowski',
  'mradermacher',
  'mlx-community',
  'lmstudio-community',
  'davidau',
  'cyankiwi',
  'maziyarpanahi',
  'thebloke',
  'quantfactory',
  'lonestriker',
  'second-state',
  'tensorblock',
  'triangle104',
  'bullerwins',
  'nightmedia',
  'axteam',
  'batiai',
  'openmed',
  'prithivmlmods',
  'phoonnx',
  'onnx-community',
  'neuralmagic',
  'cpatonn',
  'ggml-org',
]);

function detectLab(org: string): { tier: LabTier; group: string } {
  const low = org.toLowerCase();
  if (OFFICIAL_LABS[low]) {
    return { tier: 'official', group: OFFICIAL_LABS[low] };
  }
  if (QUANTIZER_ORGS.has(low)) {
    return { tier: 'quantizer', group: org };
  }
  return { tier: 'community', group: org };
}

function detectFormat(org: string, repo: string): string {
  const rl = repo.toLowerCase();
  const ol = org.toLowerCase();

  if (rl.includes('gguf') || ol.includes('gguf')) return 'GGUF';
  if (
    ol === 'mlx-community' ||
    /(?:^|[-_.])mlx(?:$|[-_.])/.test(rl) ||
    rl.endsWith('-mlx') ||
    rl.startsWith('mlx-')
  ) {
    return 'MLX';
  }
  if (rl.includes('coreml') || rl.includes('core-ml')) return 'CoreML';
  if (rl.includes('onnx') || ol.includes('onnx')) return 'ONNX';
  if (rl.includes('nvfp4') || rl.includes('mxfp4')) return 'NVFP4';
  if (/(?:^|[-_.])fp8(?:$|[-_.])/.test(rl) || rl.includes('float8')) return 'FP8';
  if (/(?:^|[-_.])awq(?:$|[-_.])/.test(rl)) return 'AWQ';
  if (/(?:^|[-_.])gptq(?:$|[-_.])/.test(rl)) return 'GPTQ';
  if (/(?:^|[-_.])exl[23](?:$|[-_.])/.test(rl)) return 'EXL2';
  if (rl.includes('openvino') || rl.endsWith('-ov')) return 'OpenVINO';
  if (rl.includes('tensorrt') || rl.includes('trt-llm') || rl.includes('trtllm')) return 'TensorRT';
  if (rl.includes('bnb-4bit') || rl.includes('bnb-8bit') || rl.includes('-bnb')) return 'BitsAndBytes';
  if (
    ol === 'sd-concepts-library' ||
    /(?:^|[-_.])(q?lora|dora|adapter|peft)(?:$|[-_.])/.test(rl)
  ) {
    return 'LoRA';
  }
  return 'Safetensors';
}

const QUANT_REGEX =
  /\b(UD-[IQ]\d_[A-Z0-9_]+|IQ[1-4]_[A-Z0-9]+|Q[1-8]_[A-Z0-9_]+|Q[2-8]_[01K]|FP8|BF16|FP16|F16|F32|NVFP4|MXFP4|INT4|INT8|W4A16|W8A8|W8A16|[234568]bit)\b/i;

function detectQuant(repo: string, format: string): string | null {
  const m = repo.match(QUANT_REGEX);
  if (m) return m[1].toUpperCase().replace('BIT', '-bit');
  if (format === 'GGUF') return 'Multi-Quant';
  if (format === 'NVFP4') return 'NVFP4';
  if (format === 'FP8') return 'FP8';
  if (format === 'AWQ' || format === 'GPTQ') return '4-bit';
  if (format === 'MLX') return 'MLX';
  return null;
}

function detectFamily(org: string, repo: string): string {
  const r = repo.toLowerCase();
  const o = org.toLowerCase();

  if (r.includes('qwen') || r.includes('qwq') || o === 'qwen') return 'Qwen';
  if (r.includes('deepseek') || o === 'deepseek-ai') return 'DeepSeek';
  if (r.includes('gemma')) return 'Gemma';
  if (r.includes('llama') || o === 'meta-llama') return 'Llama';
  if (
    r.includes('mistral') ||
    r.includes('mixtral') ||
    r.includes('ministral') ||
    r.includes('codestral') ||
    r.includes('pixtral') ||
    r.includes('devstral') ||
    r.includes('mathstral') ||
    o === 'mistralai'
  ) {
    return 'Mistral';
  }
  if (r.includes('nemotron')) return 'Nemotron';
  if (/(?:^|[-_.])phi[-_.]?[1-4]/.test(r)) return 'Phi';
  if (/(?:^|[-_.])(chat)?glm[-_.]?\d/.test(r) || r.includes('glm-') || o === 'zai-org' || o === 'thudm') return 'GLM';
  if (r.includes('kimi') || o === 'moonshotai') return 'Kimi';
  if (r.includes('minimax') || o === 'minimaxai') return 'MiniMax';
  if (r.includes('granite') || o === 'ibm-granite') return 'Granite';
  if (r.includes('whisper')) return 'Whisper';
  if (r.includes('flux') || o === 'black-forest-labs') return 'Flux';
  if (
    r.includes('stable-diffusion') ||
    r.includes('sdxl') ||
    /(?:^|[-_.])sd[-_.]?(1\.5|2\.1|3|3\.5|xl)/.test(r) ||
    o === 'sd-concepts-library' ||
    o === 'stabilityai'
  ) {
    return 'Stable Diffusion';
  }
  if (/(?:^|[-_.])wan[-_.]?2/.test(r) || o === 'wan-ai') return 'Wan Video';
  if (r.includes('olmo') || r.includes('molmo')) return 'OLMo';
  if (r.includes('smollm') || r.includes('smolvlm')) return 'SmolLM';
  if (r.includes('internlm') || r.includes('internvl')) return 'InternLM / VL';
  if (r.includes('command-r') || r.includes('command-a') || o === 'coherelabs') return 'Command';
  if (/(?:^|[-_.])gpt[-_.]?(2|3|4|5|j|neo|oss)?\b/.test(r) || o === 'openai' || o === 'openai-community') return 'GPT';
  if (r.includes('lfm') || o === 'liquidai') return 'Liquid LFM';
  if (r.includes('ling-') || r.includes('ring-') || o === 'inclusionai') return 'Ling / Ring';
  if (/(?:^|[-_.])yi[-_.]?\d/.test(r) || o === '01-ai') return 'Yi';
  if (
    r.includes('wav2vec') ||
    r.includes('hubert') ||
    r.includes('kokoro') ||
    r.includes('parler') ||
    r.includes('cosyvoice') ||
    r.includes('orpheus') ||
    r.includes('chatterbox') ||
    r.includes('f5-tts') ||
    r.includes('parakeet') ||
    r.includes('moonshine') ||
    r.includes('conformer') ||
    r.includes('speech') ||
    r.includes('tts')
  ) {
    return 'Speech / Audio';
  }
  if (
    r.includes('bert') ||
    r.includes('electra') ||
    r.includes('minilm') ||
    r.includes('xlm-r') ||
    r.includes('bge-') ||
    r.includes('e5-')
  ) {
    return 'BERT / Encoder';
  }
  if (
    /(?:^|[-_.])(flan-)?t5\b/.test(r) ||
    r.includes('bart') ||
    r.includes('opus-mt') ||
    r.includes('marian') ||
    r.includes('nllb') ||
    o === 'helsinki-nlp' ||
    o === 'windytranslate'
  ) {
    return 'T5 / Seq2Seq';
  }
  if (
    o === 'timm' ||
    r.includes('resnet') ||
    r.includes('swin') ||
    r.includes('convnext') ||
    r.includes('efficientnet') ||
    r.includes('yolo') ||
    r.includes('detr') ||
    r.includes('siglip') ||
    r.includes('clip') ||
    r.includes('dino') ||
    r.includes('vjepa') ||
    /(?:^|[-_.])vit[-_.]/.test(r)
  ) {
    return 'Vision Backbone';
  }
  return 'Other';
}

function detectCategory(org: string, repo: string, family: string, format: string): string {
  const r = repo.toLowerCase();
  const o = org.toLowerCase();

  if (format === 'LoRA' || o === 'sd-concepts-library') return 'LoRA & Adapters';
  if (
    r.includes('whisper') ||
    r.includes('tts') ||
    r.includes('asr') ||
    r.includes('speech') ||
    r.includes('audio') ||
    r.includes('wav2vec') ||
    r.includes('transcribe') ||
    r.includes('vad') ||
    r.includes('voice') ||
    family === 'Speech / Audio' ||
    family === 'Whisper'
  ) {
    return 'Audio & Speech';
  }
  if (
    family === 'Flux' ||
    family === 'Stable Diffusion' ||
    family === 'Wan Video' ||
    r.includes('diffusion') ||
    r.includes('text-to-image') ||
    r.includes('text-to-video') ||
    r.includes('image-to-video') ||
    r.includes('avatar') ||
    r.includes('vae') ||
    r.includes('controlnet')
  ) {
    return 'Image & Video Gen';
  }
  if (
    r.includes('embed') ||
    r.includes('rerank') ||
    r.includes('bge-') ||
    r.includes('minilm') ||
    r.includes('colbert') ||
    o === 'sentence-transformers' ||
    o === 'baai' ||
    o === 'nomic-ai' ||
    o === 'jinaai'
  ) {
    return 'Embeddings & Rerank';
  }
  if (
    o === 'helsinki-nlp' ||
    o === 'windytranslate' ||
    r.includes('opus-mt') ||
    r.includes('translate') ||
    r.includes('nllb') ||
    r.includes('marian')
  ) {
    return 'Translation';
  }
  if (
    r.includes('coder') ||
    r.includes('codellama') ||
    r.includes('codestral') ||
    r.includes('devstral') ||
    r.includes('starcoder') ||
    r.includes('codegemma') ||
    r.includes('wikisql') ||
    /(?:^|[-_.])code(?:$|[-_.])/.test(r)
  ) {
    return 'Coding';
  }
  if (
    r.includes('-vl') ||
    r.includes('vlm') ||
    r.includes('vision') ||
    r.includes('llava') ||
    r.includes('pixtral') ||
    r.includes('paligemma') ||
    r.includes('molmo') ||
    r.includes('ocr') ||
    family === 'Vision Backbone' ||
    o === 'timm'
  ) {
    return 'Vision & Multimodal';
  }
  if (
    r.includes('thinking') ||
    r.includes('reason') ||
    r.includes('qwq') ||
    /(?:^|[-_.])r1(?:$|[-_.])/.test(r) ||
    r.includes('distill') ||
    r.includes('math')
  ) {
    return 'Reasoning';
  }
  if (
    family === 'BERT / Encoder' ||
    family === 'T5 / Seq2Seq' ||
    o === 'openmed' ||
    r.includes('ner') ||
    r.includes('sentiment') ||
    r.includes('glue') ||
    r.includes('squad') ||
    r.includes('classifier')
  ) {
    return 'NLP & Classic';
  }
  return 'LLM & Chat';
}

function parseParams(repo: string): {
  params_b: number | null;
  active_params_b: number | null;
  is_moe: number;
} {
  // Check MoE NxMB like 8x7B, 8x22B
  const nxm = repo.match(/(?:^|[-_.\s])(\d+)x(\d+(?:\.\d+)?)B(?:$|[-_.\s])/i);
  if (nxm) {
    const experts = parseFloat(nxm[1]);
    const perExpert = parseFloat(nxm[2]);
    // Rough total accounting for shared embeddings/layers (~0.85 * N * size)
    const total = Math.round(experts * perExpert * 0.85 * 10) / 10;
    return { params_b: total, active_params_b: Math.round(perExpert * 2 * 10) / 10, is_moe: 1 };
  }

  // Check Total + Active like 30B-A4B, 235B-A22B, 35B-A3B
  const moeActive = repo.match(/(?:^|[-_.\s])(\d+(?:\.\d+)?)B[-_.]A(\d+(?:\.\d+)?)B(?:$|[-_.\s])/i);
  if (moeActive) {
    const total = parseFloat(moeActive[1]);
    const active = parseFloat(moeActive[2]);
    if (total > 0 && total <= 5000) {
      return { params_b: total, active_params_b: active, is_moe: 1 };
    }
  }

  // Standard billion params like 7B, 32B, 0.5B, 1.7B, 27B
  const bMatch = repo.match(/(?:^|[-_.\s])(\d+(?:\.\d+)?)B(?:$|[-_.\s])/i);
  if (bMatch) {
    const val = parseFloat(bMatch[1]);
    if (val > 0 && val <= 5000) {
      const isMoe = /\bmoe\b/i.test(repo) ? 1 : 0;
      return { params_b: val, active_params_b: null, is_moe: isMoe };
    }
  }

  // Million params like 568M, 278M, 350M, 135M (avoid matching Q4_K_M etc.)
  const mMatch = repo.match(/(?:^|[-_.\s])(\d{2,4})M(?:$|[-_.\s])/);
  if (mMatch) {
    const val = parseFloat(mMatch[1]);
    if (val >= 10 && val <= 2000) {
      return { params_b: Math.round((val / 1000) * 1000) / 1000, active_params_b: null, is_moe: 0 };
    }
  }

  return { params_b: null, active_params_b: null, is_moe: /\bmoe\b/i.test(repo) ? 1 : 0 };
}

function getSizeBucket(paramsB: number | null): string {
  if (paramsB === null) return 'unknown';
  if (paramsB < 1) return 'tiny';
  if (paramsB < 5) return 'small';
  if (paramsB < 16) return 'medium';
  if (paramsB < 46) return 'large';
  if (paramsB <= 110) return 'xl';
  return 'frontier';
}

function estimateRamGb(paramsB: number | null, format: string, quant: string | null): number | null {
  if (paramsB === null) return null;
  let bytesPerParam = 2.05; // default BF16/FP16 safetensors

  const q = (quant || '').toUpperCase();
  if (q.includes('Q2') || q.includes('2-BIT') || q.includes('IQ2')) bytesPerParam = 0.38;
  else if (q.includes('Q3') || q.includes('3-BIT') || q.includes('IQ3')) bytesPerParam = 0.48;
  else if (q.includes('Q4') || q.includes('IQ4') || q.includes('4-BIT') || q.includes('INT4') || q.includes('NVFP4') || q.includes('MXFP4')) bytesPerParam = 0.62;
  else if (q.includes('Q5')) bytesPerParam = 0.75;
  else if (q.includes('Q6') || q.includes('6-BIT')) bytesPerParam = 0.85;
  else if (q.includes('Q8') || q.includes('8-BIT') || q.includes('INT8') || q.includes('FP8')) bytesPerParam = 1.08;
  else if (q.includes('F32')) bytesPerParam = 4.0;
  else if (format === 'GGUF') bytesPerParam = 0.65; // typical Q4_K_M pick from multi-quant repo
  else if (format === 'MLX') bytesPerParam = 0.65;
  else if (format === 'AWQ' || format === 'GPTQ' || format === 'EXL2' || format === 'NVFP4' || format === 'BitsAndBytes') bytesPerParam = 0.65;
  else if (format === 'FP8') bytesPerParam = 1.08;
  else if (format === 'LoRA') return 0.5;

  const overhead = paramsB < 1 ? 0.4 : paramsB < 10 ? 1.2 : 2.5;
  return Math.round((paramsB * bytesPerParam + overhead) * 10) / 10;
}

function getCompatibility(format: string): {
  compat_macos_arm: CompatLevel;
  compat_macos_intel: CompatLevel;
  compat_linux_cuda: CompatLevel;
  compat_linux_cpu: CompatLevel;
  compat_windows: CompatLevel;
  auto_runnable: number;
  recommended_runtime: string;
} {
  switch (format) {
    case 'GGUF':
      return {
        compat_macos_arm: 'native',
        compat_macos_intel: 'supported',
        compat_linux_cuda: 'native',
        compat_linux_cpu: 'supported',
        compat_windows: 'native',
        auto_runnable: 1,
        recommended_runtime: 'llama.cpp (Metal / CUDA / CPU)',
      };
    case 'MLX':
      return {
        compat_macos_arm: 'native',
        compat_macos_intel: 'incompatible',
        compat_linux_cuda: 'incompatible',
        compat_linux_cpu: 'incompatible',
        compat_windows: 'incompatible',
        auto_runnable: 1,
        recommended_runtime: 'Apple MLX (mlx-lm)',
      };
    case 'CoreML':
      return {
        compat_macos_arm: 'native',
        compat_macos_intel: 'supported',
        compat_linux_cuda: 'incompatible',
        compat_linux_cpu: 'incompatible',
        compat_windows: 'incompatible',
        auto_runnable: 0,
        recommended_runtime: 'Apple Core ML',
      };
    case 'ONNX':
      return {
        compat_macos_arm: 'supported',
        compat_macos_intel: 'supported',
        compat_linux_cuda: 'native',
        compat_linux_cpu: 'supported',
        compat_windows: 'native',
        auto_runnable: 0,
        recommended_runtime: 'ONNX Runtime',
      };
    case 'OpenVINO':
      return {
        compat_macos_arm: 'partial',
        compat_macos_intel: 'supported',
        compat_linux_cuda: 'supported',
        compat_linux_cpu: 'native',
        compat_windows: 'native',
        auto_runnable: 0,
        recommended_runtime: 'Intel OpenVINO',
      };
    case 'AWQ':
    case 'GPTQ':
    case 'EXL2':
    case 'FP8':
    case 'NVFP4':
    case 'TensorRT':
    case 'BitsAndBytes':
      return {
        compat_macos_arm: 'incompatible',
        compat_macos_intel: 'incompatible',
        compat_linux_cuda: 'native',
        compat_linux_cpu: 'incompatible',
        compat_windows: 'supported',
        auto_runnable: 0,
        recommended_runtime:
          format === 'EXL2'
            ? 'ExLlamaV2 (NVIDIA CUDA)'
            : format === 'TensorRT'
              ? 'TensorRT-LLM (NVIDIA CUDA)'
              : 'vLLM / SGLang (NVIDIA CUDA)',
      };
    case 'LoRA':
      return {
        compat_macos_arm: 'supported',
        compat_macos_intel: 'partial',
        compat_linux_cuda: 'native',
        compat_linux_cpu: 'partial',
        compat_windows: 'supported',
        auto_runnable: 0,
        recommended_runtime: 'PEFT / Diffusers (with Base Model)',
      };
    case 'Safetensors':
    default:
      return {
        compat_macos_arm: 'supported',
        compat_macos_intel: 'partial',
        compat_linux_cuda: 'native',
        compat_linux_cpu: 'partial',
        compat_windows: 'native',
        auto_runnable: 0,
        recommended_runtime: 'PyTorch / Transformers / vLLM (or convert to GGUF/MLX)',
      };
  }
}

export function classifyMagnetEntry(input: {
  btih: string;
  btmh: string | null;
  org: string;
  repo: string;
  commit_sha: string | null;
  shard: string;
  magnet: string;
  webseed: string | null;
}): ClassifiedModel {
  const { tier, group } = detectLab(input.org);
  const format = detectFormat(input.org, input.repo);
  const quant = detectQuant(input.repo, format);
  const family = detectFamily(input.org, input.repo);
  const category = detectCategory(input.org, input.repo, family, format);
  const { params_b, active_params_b, is_moe } = parseParams(input.repo);
  const size_bucket = getSizeBucket(params_b);
  const est_ram_gb = estimateRamGb(params_b, format, quant);
  const compat = getCompatibility(format);

  return {
    btih: input.btih,
    btmh: input.btmh,
    org: input.org,
    repo: input.repo,
    full_name: `${input.org}/${input.repo}`,
    commit_sha: input.commit_sha,
    shard: input.shard,
    magnet: input.magnet,
    webseed: input.webseed,
    is_btv2: input.btmh ? 1 : 0,
    lab_tier: tier,
    lab_group: group,
    family,
    category,
    format,
    quant,
    params_b,
    active_params_b,
    is_moe,
    size_bucket,
    est_ram_gb,
    ...compat,
  };
}
