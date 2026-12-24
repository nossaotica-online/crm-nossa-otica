// O Supabase devolve no máximo 1.000 linhas por consulta e não avisa que
// cortou. Aqui a lista é buscada em blocos até acabar. Sem import nenhum: o
// teste (scripts/test-fetch-all.mjs) roda este arquivo direto no Node.

/** Não pode ser maior que o "Max rows" da API no Supabase (padrão: 1.000). */
export const FETCH_BLOCK = 1000;

interface BlockResult {
  data: unknown[] | null;
  error: { message: string } | null;
}

/**
 * Junta todos os blocos de uma consulta. A consulta precisa trazer o `id` e
 * terminar em `.order('id').range(from, to)`: sem uma ordem que nunca empata, o
 * banco pode repetir ou pular linhas entre um bloco e outro.
 * Se um bloco falhar, devolve só o erro — nunca uma lista pela metade.
 */
export const fetchAll = async (
  getBlock: (from: number, to: number) => PromiseLike<BlockResult>,
): Promise<BlockResult> => {
  // Por id: um cadastro feito durante a busca empurra a lista e faz a última
  // linha de um bloco reaparecer no seguinte.
  const rows = new Map<unknown, unknown>();
  for (let from = 0; ; from += FETCH_BLOCK) {
    const { data, error } = await getBlock(from, from + FETCH_BLOCK - 1);
    if (error) return { data: null, error };
    const block = data || [];
    for (const row of block) rows.set((row as { id: unknown }).id, row);
    if (block.length < FETCH_BLOCK) return { data: [...rows.values()], error: null };
  }
};
