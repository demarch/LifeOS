import RecipeDetail from '@/components/pages/receitas/RecipeDetail';

export default function ReceitaPage({ params }: { params: { id: string } }) {
  return <RecipeDetail id={params.id} />;
}
