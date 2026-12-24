import { carregarExemplos } from '../composicao';
import { carregarArquivoEnv, carregarConfig, identificadorEmbedding } from '../config';
import { lerDataset } from '../dataset/ler';
import { ServicoEmbedding } from '../embeddings/servico';
import { BancoPostgres } from '../persistencia/postgres';

/**
 * Aplica a migracao e grava os exemplos de treino mascarados no Postgres. Fica em src/ para ir
 * compilado na imagem: o docker compose roda `node dist/cli/seed.js` antes de subir a API.
 */
export async function seed(): Promise<number> {
  carregarArquivoEnv();
  const config = carregarConfig();
  if (!config.databaseUrl) throw new Error('Defina DATABASE_URL. O seed grava apenas o texto mascarado.');
  const embeddings = new ServicoEmbedding(
    config.usarEmbeddingGateway ? 'gateway' : 'local',
    config.modeloEmbedding,
    config.dimensoes,
  );
  const banco = await BancoPostgres.conectar(config.databaseUrl, identificadorEmbedding(config));
  try {
    const treino = lerDataset().filter((item) => item.split === 'treino');
    const exemplos = await carregarExemplos(treino, embeddings);
    await banco.substituirExemplos(exemplos, identificadorEmbedding(config));
    console.log(`seed gravou ${exemplos.length} exemplos mascarados com ${identificadorEmbedding(config)}`);
    return exemplos.length;
  } finally {
    await banco.fechar();
  }
}

if (require.main === module) {
  seed().catch((erro: unknown) => {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exit(1);
  });
}
