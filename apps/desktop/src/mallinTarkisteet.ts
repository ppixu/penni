/** Revisio, jonka tiedostoista tarkisteet ovat. Sama kuin LUKUMALLI.revisio (testi vartioi). */
export const TARKISTEIDEN_REVISIO = 'd1ea95774d40a29f0479bf9138cdf488a0394b6b';

/**
 * Lukumallin tiedostojen SHA-256-tarkisteet kiinnitetyssä revisiossa. Isot tiedostot: Hugging
 * Facen tiedostoluettelon (`/api/models/<malli>/tree/<revisio>?recursive=true`) `lfs.oid`. Pienet:
 * laskettu ladatusta tiedostosta, kun sen git-tunniste (`oid`) on täsmännyt luetteloon. Tiedostoa,
 * joka ei ole tässä, ei ladata.
 */
export const MALLIN_TARKISTEET: ReadonlyMap<string, string> = new Map([
  ['chat_template.jinja', '273d8e0e683b885071fb17e08d71e5f2a5ddfb5309756181681de4f5a1822d80'],
  ['config.json', '36fed6a902ccd06ef19a452bd5a0750bd88fe347d06ab75ef515615bac5b296d'],
  ['generation_config.json', 'dc0cbe66543f310896469b7b1448af792f403293a1080baaf04d586c57b23e48'],
  [
    'onnx/decoder_model_merged.onnx',
    '7f656402e0bd35ae1db8c3627590e6f4fe9b0d96955b497e1cbb333bf99d1a64',
  ],
  [
    'onnx/decoder_model_merged.onnx_data',
    'cd00ca5012d5664e873755e51660d553b57b1d604e282282ebde4d658e92c3b4',
  ],
  [
    'onnx/decoder_model_merged.onnx_data_1',
    '7f32dee5779b23c5168186a451d239758e8a5a26ff594e633a6b26f27ff6c4f8',
  ],
  [
    'onnx/decoder_model_merged_fp16.onnx',
    'c2f332890fb1cdb8ee05e21a52e871ba3333f6149a30de97c4cfb0227207e674',
  ],
  [
    'onnx/decoder_model_merged_fp16.onnx_data',
    '54f347bfecebce992112371b5db5232a3a2f51c93d1deaa5b4cf41590dd246ae',
  ],
  [
    'onnx/decoder_model_merged_q4.onnx',
    'cfb338c5112e11e2a123d6d03d8870cd800883ee333ec0a25289482b609a16f8',
  ],
  [
    'onnx/decoder_model_merged_q4.onnx_data',
    'fb38200610a2206aa4c10f4c5f41c08107e2b0b44968166943b3937a1eb11f84',
  ],
  [
    'onnx/decoder_model_merged_q4f16.onnx',
    '34e17c8e2035919df86ab1f52b41999a1bd18ba96b49dba6ac8d340aae652006',
  ],
  [
    'onnx/decoder_model_merged_q4f16.onnx_data',
    '468cf83a51e81e27ffb4210268b1b09979e68dd128ad5fe347e5d08721cecc41',
  ],
  [
    'onnx/decoder_model_merged_quantized.onnx',
    'e75ff479def46f433b3dde7dcdbd765bf0cf9c587c17641b1caffc0ddf7a1eb4',
  ],
  [
    'onnx/decoder_model_merged_quantized.onnx_data',
    '5b0487052132d1aa1760c98eb960af6e57d6b48569c67bb993a5e7601213a07c',
  ],
  ['onnx/embed_tokens.onnx', 'ee203ac028780a0f11b41dd8bc2dbe421eff24e1bf06a483d098f4b00ab8108c'],
  [
    'onnx/embed_tokens.onnx_data',
    '91b62c11c47aa68048a8db37998b1796686ba78465155874a82d7852661bdd66',
  ],
  [
    'onnx/embed_tokens_fp16.onnx',
    'baf83f8cc8d9f0d4f848df26c147864da325d0c833d812d1fca55180f3cc02ac',
  ],
  [
    'onnx/embed_tokens_fp16.onnx_data',
    '24375b3c4ceac14cb5a66efa63545eae9ca0f37a6b57ea7a713797784249771b',
  ],
  ['onnx/embed_tokens_q4.onnx', '8773dcf4858f855bfce13def4356ca17e0bc516a477154496b6ffb6dd6d084dc'],
  [
    'onnx/embed_tokens_q4.onnx_data',
    '9210b1d26eb14136d3522584d17da14cc5f4b82b6f5607e6d80d59424a8cbe99',
  ],
  [
    'onnx/embed_tokens_q4f16.onnx',
    '8218531ac44ae9978d50647f1d907c53c308f758514b992504238c77843c254d',
  ],
  [
    'onnx/embed_tokens_q4f16.onnx_data',
    'ec4a1f13ff942653b52000a7a0ec40504110d8be9a0ecab2da4d3063588ed563',
  ],
  [
    'onnx/embed_tokens_quantized.onnx',
    'b7fbfcba9b79fbbe028d114809b5797b4409236408b00c9108f49a0fb0314908',
  ],
  [
    'onnx/embed_tokens_quantized.onnx_data',
    'e4748f09e09faa4824237bd89be44931ea1fd6e049b34dc290ecd320df83d5f3',
  ],
  ['onnx/vision_encoder.onnx', '3886f774f640e7689dc33d928260e6295e903ed757b1048675ede4a001abf588'],
  [
    'onnx/vision_encoder.onnx_data',
    '143c477b64fc329443be551512e12c1be0c49af46e9196d8805a516641b111a6',
  ],
  [
    'onnx/vision_encoder_fp16.onnx',
    'eaf24c4d6e512300d6d8d47dc96ce144e2a2ed334b5e58f3463c6a284ac53a4a',
  ],
  [
    'onnx/vision_encoder_fp16.onnx_data',
    '83a2b4babd9a146dd28cb925609413422f0ba0f47474c3e4704620f1190fbd25',
  ],
  [
    'onnx/vision_encoder_q4.onnx',
    'bc3ecbf4d75759ccb3c197164777e07de9e0fdd606a07127e48b39385fdf6122',
  ],
  [
    'onnx/vision_encoder_q4.onnx_data',
    '98aebedf02fc5414fd1c7f06a6580b42e272600ace9ecd33bfbc479a0c541c64',
  ],
  [
    'onnx/vision_encoder_q4f16.onnx',
    '38af0f1a2ef1d1d9c80ba4fd3bb59db8481b03b5e062999b4d6d9d14e9e0fc7b',
  ],
  [
    'onnx/vision_encoder_q4f16.onnx_data',
    '0847376fcef41cb3874a21f0eb1b75428502537e16f360bdbf854e71ef552319',
  ],
  [
    'onnx/vision_encoder_quantized.onnx',
    '6a2b32b884c025bde77b57187c31fbdbbc23aa6e281b7798f6a3ee8f4b88d106',
  ],
  [
    'onnx/vision_encoder_quantized.onnx_data',
    '0d3817994c41f4be85b6ded136db6eefc483569dba1705a0ec7fdde279e1a3d3',
  ],
  ['preprocessor_config.json', '6a970fd06f30e6943b3e2c14d5d3b42d49b06cf99b99103d56689bef462d90f8'],
  ['processor_config.json', '14932921ca485d458a04dafd8069fbb0a4505622a48208d19ed247115801385b'],
  ['tokenizer.json', '89da80cc6689bef4d90cc1028249436975ffb0814618f1d93c65310e05801a9b'],
  ['tokenizer_config.json', 'c4cd279f8fed1ddea0d23ab13e7ec255b15fcad0200ec0487fb853d880b0b40b'],
]);
